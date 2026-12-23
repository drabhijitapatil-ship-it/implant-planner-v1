import { term } from '@/utils/clinic';
import { THEME } from '@/constants/theme';
import React, { useState, useEffect, useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  ActivityIndicator,
  Alert,
  TextInput,
  Modal,
  FlatList,
  Platform,
} from "react-native";
import { TouchableOpacity } from "@/components/Touchable";
import ScrollView from "@/components/KeyboardAwareScrollView";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import api from "../utils/api";
import ExportPrintMenu from "./ExportPrintMenu";
import BackButton from "./BackButton";
import { getImplantDetails } from "../constants/implantIndications";
import ColorStripe from "./ColorStripe";
import { SitePlan, libraryProcedureNames } from "../constants/sitePlan";
import {
  evaluateImplantSafety,
  shortSafetyChip,
  rankImplantsByCloseness,
  type SafetyVerdict,
} from "../utils/implantSafety";
import {
  validateImplantSelection,
  detectBridgeCandidates,
  detectCantileverCandidates,
  describeBridgeCandidate,
  describeCantileverCandidate,
  BRIDGE_MATERIALS,
  type BridgeMaterial,
  type BridgeCandidate,
  clusterOfTooth,
} from "../utils/implantValidation";
import RevisionComparisonModal, {
  type ComparisonRevision,
} from "./RevisionComparisonModal";
import ZygomaImplantSelection, {
  type ZygImplantRow,
} from "./ZygomaImplantSelection";
import { notify } from '../utils/toast';
import ToastHost from './ToastHost';

// ── Drilling Protocol PDF helpers (A4, backend-rendered) ────────────────────
type DrillingPdfPayload = {
  implant: { brand: string; system: string; diameter: number; length?: number };
  bone: string;
  tooth: string;
  patientName?: string;
  patientId?: string;
  procedureDate?: string;
  procedureId?: string;
  steps?: {
    step: number;
    drill: string;
    speed: string;
    depth: string;
    note: string;
  }[];
};

/** Build the POST body expected by /api/drilling-protocols/export-pdf. */
function buildDrillingPdfBody(payload: DrillingPdfPayload) {
  return {
    brand: payload.implant.brand,
    system: payload.implant.system,
    diameter: payload.implant.diameter,
    length: payload.implant.length || 0,
    bone_density: payload.bone || "D2",
    tooth: payload.tooth,
    patient_name: payload.patientName || "",
    patient_id: payload.patientId || "",
    procedure_date: payload.procedureDate || "",
    procedure_id: payload.procedureId || "",
    // Forward pre-computed steps so PDF always renders, even for brand/system
    // combos that aren't in the backend's DRILLING_PROTOCOLS dictionary.
    steps: payload.steps || [],
  };
}

/** Web-only: fetch as browser Blob via axios. */
async function fetchDrillingPdfBlob(
  payload: DrillingPdfPayload,
): Promise<Blob> {
  const res = await api.post(
    "/drilling-protocols/export-pdf",
    buildDrillingPdfBody(payload),
    {
      responseType: "blob",
    },
  );
  return new Blob([res.data], { type: "application/pdf" });
}

/** Native-safe: POST → ArrayBuffer → base64 → temp file on disk. Returns file URI. */
async function fetchDrillingPdfToCacheNative(
  payload: DrillingPdfPayload,
  filename: string,
): Promise<string | null> {
  try {
    const res = await api.post(
      "/drilling-protocols/export-pdf",
      buildDrillingPdfBody(payload),
      {
        responseType: "arraybuffer",
      },
    );
    const { Buffer } = await import("buffer");
    const base64 = Buffer.from(res.data).toString("base64");
    const FileSystem = await import("expo-file-system/legacy");
    const path = `${FileSystem.cacheDirectory}${filename}`;
    await FileSystem.writeAsStringAsync(path, base64, {
      encoding: FileSystem.EncodingType.Base64,
    });
    return path;
  } catch (err) {
    console.error(
      "[DrillingProtocol] fetchDrillingPdfToCacheNative failed:",
      err,
    );
    return null;
  }
}

async function printDrillingProtocolPdf(payload: DrillingPdfPayload) {
  try {
    if (Platform.OS === "web") {
      const blob = await fetchDrillingPdfBlob(payload);
      const url = URL.createObjectURL(blob);
      const iframe = document.createElement("iframe");
      iframe.style.position = "fixed";
      iframe.style.right = "0";
      iframe.style.bottom = "0";
      iframe.style.width = "0";
      iframe.style.height = "0";
      iframe.style.border = "0";
      iframe.src = url;
      document.body.appendChild(iframe);
      iframe.onload = () => {
        try {
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
        } catch {
          window.open(url, "_blank");
        }
      };
      setTimeout(() => {
        try {
          document.body.removeChild(iframe);
        } catch {}
        URL.revokeObjectURL(url);
      }, 60000);
      return;
    }
    // Native: save to cache then route via expo-print.
    const filename = `DrillingProtocol_${payload.implant.brand}_${payload.implant.diameter}x${payload.implant.length || ""}_${payload.bone}.pdf`;
    const uri = await fetchDrillingPdfToCacheNative(payload, filename);
    if (!uri) throw new Error("Could not prepare PDF for printing");
    const Print = await import("expo-print");
    await Print.printAsync({ uri });
  } catch (err) {
    console.error("[DrillingProtocol] Print failed:", err);
    notify("Print failed", "Could not open the drilling protocol PDF.");
  }
}

async function exportDrillingProtocolPdf(payload: DrillingPdfPayload) {
  const filename = `DrillingProtocol_${payload.implant.brand}_${payload.implant.diameter}x${payload.implant.length || ""}_${payload.bone}.pdf`;
  try {
    if (Platform.OS === "web") {
      const blob = await fetchDrillingPdfBlob(payload);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      // Delay revoke so mobile Safari/Chrome finish fetching the blob before it's released.
      setTimeout(() => URL.revokeObjectURL(url), 15000);
      return;
    }
    // Native: save to cache then trigger iOS/Android Share sheet.
    const uri = await fetchDrillingPdfToCacheNative(payload, filename);
    if (!uri) throw new Error("Could not prepare PDF for export");
    const Sharing = await import("expo-sharing");
    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(uri, {
        mimeType: "application/pdf",
        dialogTitle: "Drilling Protocol",
        UTI: "com.adobe.pdf",
      });
    } else {
      const WebBrowser = await import("expo-web-browser");
      await WebBrowser.openBrowserAsync(uri);
    }
  } catch (err) {
    console.error("[DrillingProtocol] Export failed:", err);
    notify("Export failed", "Could not export the drilling protocol PDF.");
  }
}

// ── FDI Tooth Chart Data ───────────────────────────────────
const UPPER_RIGHT = ["17", "16", "15", "14", "13", "12", "11"];
const UPPER_LEFT = ["21", "22", "23", "24", "25", "26", "27"];
const LOWER_RIGHT = ["47", "46", "45", "44", "43", "42", "41"];
const LOWER_LEFT = ["31", "32", "33", "34", "35", "36", "37"];

// iter-400: compact one-line summary of a replacement's Bone & Soft Tissue
// Augmentation capture (AugStep2Form schema) for the revision tiles.
const augSummary = (aug: any): string | null => {
  if (!aug || typeof aug !== "object") return null;
  const parts: string[] = [];
  if ((aug.procedures_performed || []).length)
    parts.push((aug.procedures_performed || []).join(", "));
  const mats: string[] = [];
  if (aug.autogenous_used === "Yes") mats.push("Autogenous");
  if (aug.allograft_used === "Yes") mats.push("Allograft");
  mats.push(...(aug.other_graft_materials || []));
  if (mats.length) parts.push(`Graft: ${mats.join(", ")}`);
  if (aug.membrane_used === "Yes")
    parts.push(`Membrane: ${(aug.membrane_types || []).join(", ") || "Yes"}`);
  if (aug.soft_tissue_graft === "Yes")
    parts.push(
      `Soft tissue: ${(aug.soft_tissue_types || []).join(", ") || "Yes"}`,
    );
  if (aug.healing_protocol)
    parts.push(
      `Healing: ${aug.healing_protocol === "Custom" ? aug.healing_custom_text || "Custom" : aug.healing_protocol}`,
    );
  return parts.length ? parts.join(" · ") : null;
};
const TOOTH_TYPE: Record<string, string> = {};
["16", "17", "26", "27", "36", "37", "46", "47"].forEach(
  (t) => (TOOTH_TYPE[t] = "molar"),
);
["14", "15", "24", "25", "34", "35", "44", "45"].forEach(
  (t) => (TOOTH_TYPE[t] = "premolar"),
);
["13", "23", "33", "43"].forEach((t) => (TOOTH_TYPE[t] = "canine"));
["11", "12", "21", "22", "31", "32", "41", "42"].forEach(
  (t) => (TOOTH_TYPE[t] = "incisor"),
);

interface ImplantSystem {
  brand: string;
  system: string;
  diameters: number[];
  lengths: number[];
  count: number;
  indication?: string;
  restricted_teeth?: string[];
  indicated_teeth?: string[];
  indicated_procedures?: string[];
  indicated_bone_types?: string[];
}
interface ImplantPlanItem {
  position: string;
  brand: string;
  system: string;
  diameter: number;
  length: number;
  bone_width?: number;
  bone_height?: number;
  bone_type?: string;
  risk_level?: string;
  risk_score?: number;
  // iter-Jun-2026 (v6): Zygoma/Pterygoid extended fields
  implant_type?: "conventional" | "zygoma" | "pterygoid";
  side?: "Right" | "Left" | "";
  row_label?: string;
}
interface Props {
  procedureId: string;
  isOwner?: boolean;
  userRole: string;
  torqueValues?: number[];
  procedureStatus?: string;
  procedureType?: string;
  status?: string;
  readOnly?: boolean;
  medicalAssessment?: Record<string, string>;
  /** Optional patient context forwarded to the Drilling Protocol PDF header banner. */
  patientName?: string;
  patientId?: string;
  procedureDate?: string;
  /** Phase 1 missing teeth — required for the bridge / single-implant correlation rules. */
  teethPresent?: string[];
  /** Phase 1 FDI chart red-marked teeth — when provided, ONLY these teeth are
   *  selectable in the Implant Planning modal's tooth picker. Others are locked. */
  missingTeeth?: string[];
  /** Per-tooth Phase 1 edentulous-site measurements keyed by FDI code.
   *  When the student taps a pending tooth, the modal auto-fills Bone Width
   *  (from mesiodistal space) and Bone Height (from occlusocervical height). */
  edentulousSiteMeasurements?: Record<string, { oc?: string; md?: string }>;
  /** Flat single-tooth fallback from Phase 1 Step 1 when only 1 tooth is marked. */
  defaultOcclusocervical?: string;
  defaultMesiodistal?: string;
  /** Fired when the student confirms a 3-unit bridge on a candidate. Parent persists
   *  these on the procedure document (default prosthesis + bridge material). */
  onBridgeConfirmed?: (info: {
    design: string;
    material: BridgeMaterial;
    pontics: string[];
    implants: string[];
  }) => void;
  /** Callback fired whenever implant plans are updated, passing current plans and completion status. */
  onPlanUpdated?: (plans: ImplantPlanItem[], isComplete: boolean) => void;
  /** Dec 2026: Phase 1 per-site plan (FDI → site type / sinus lift) so the
   *  implant picker matches indications per site, e.g. an immediate site in a
   *  Multiple Implants case. */
  sitePlan?: SitePlan;
}

// ── Drilling Protocol Generator ────────────────────────────
function isPhase1Status(status?: string | null): boolean {
  if (!status) return true;
  return [
    "draft",
    "pending_phase1",
    "phase1",
    "phase1_step1",
    "phase1_step2",
    "phase1_step3",
    "phase1_step4",
  ].includes(status.toLowerCase());
}
// Generates a system-specific drilling sequence based on brand, implant diameter, bone type, and length
function generateDrillingProtocol(
  brand: string,
  system: string,
  diameter: number,
  boneType: string,
  length?: number,
): {
  step: number;
  drill: string;
  speed: string;
  depth: string;
  note: string;
}[] {
  const d = diameter;
  const isHardBone = boneType === "D1" || boneType === "D2";
  const isSoftBone = boneType === "D3" || boneType === "D4";

  // ── MIS Lance+ specific protocol ──
  if (brand === "MIS" && system === "Lance +") {
    const MIS_DRILLS = [1.9, 2.4, 3.1, 3.65, 4.1, 4.9];
    const FINAL_DRILL: Record<number, number> = {
      3.3: 3.1,
      3.75: 3.65,
      4.2: 4.1,
      5.0: 4.9,
    };
    const UNDERPREP: Record<number, number> = {
      3.3: 2.4,
      3.75: 3.1,
      4.2: 3.65,
      5.0: 4.1,
    };
    const finalDrill = FINAL_DRILL[d] || d;
    const underprepStop = UNDERPREP[d] || finalDrill;
    const depthStr = length ? `${length}` : "Working length";
    const proto: {
      step: number;
      drill: string;
      speed: string;
      depth: string;
      note: string;
    }[] = [];
    let s = 1;
    proto.push({
      step: s++,
      drill: "Marking Drill 1.9mm",
      speed: "1200-1500 RPM",
      depth: "Mark site",
      note: "Mark osteotomy site.",
    });
    proto.push({
      step: s++,
      drill: "Pilot Drill 2.4mm",
      speed: "1200-1500 RPM",
      depth: depthStr,
      note: "Establish osteotomy direction. Copious irrigation.",
    });
    if (isHardBone) {
      const intermediates = MIS_DRILLS.filter(
        (x) => x > 2.4 && x <= finalDrill,
      );
      for (const dd of intermediates) {
        const label =
          dd === finalDrill ? `Final Drill ${dd}mm` : `Drill ${dd}mm`;
        const rpm = dd === finalDrill ? "200-600 RPM" : "500-700 RPM";
        proto.push({
          step: s++,
          drill: label,
          speed: rpm,
          depth: depthStr,
          note:
            dd === finalDrill
              ? "Final diameter reached."
              : "Sequential widening.",
        });
      }
      if (boneType === "D1") {
        proto.push({
          step: s++,
          drill: `Countersink ${d}mm`,
          speed: "200-400 RPM",
          depth: "Cortical",
          note: "Dense cortical bone (D1) only.",
        });
      }
    } else {
      const intermediates = MIS_DRILLS.filter(
        (x) => x > 2.4 && x <= underprepStop,
      );
      for (const dd of intermediates) {
        proto.push({
          step: s++,
          drill: `Drill ${dd}mm`,
          speed: "500-700 RPM",
          depth: depthStr,
          note: "Under-preparation for primary stability.",
        });
      }
    }
    proto.push({
      step: s++,
      drill: `MIS LANCE+ Implant (${d}mm)`,
      speed: "15-25 RPM",
      depth: depthStr,
      note: `${d}mm${length ? ` x ${length}mm` : ""} — Triple Thread, High Primary Stability. 35-50 Ncm.`,
    });
    return proto;
  }

  // ── Ankylos C/X specific protocol ──
  if (brand === "Dentsply Sirona" && system === "Ankylos C/X") {
    const ANKYLOS_DRILL_MAP: Record<
      number,
      { series: string; color: string; twist: number }
    > = {
      3.5: { series: "A", color: "Red", twist: 2.9 },
      4.5: { series: "B", color: "Yellow", twist: 3.8 },
      5.5: { series: "C", color: "Blue", twist: 4.7 },
      7.0: { series: "D", color: "Green", twist: 5.7 },
    };
    const dm = ANKYLOS_DRILL_MAP[d];
    if (!dm) return [];
    const proto: {
      step: number;
      drill: string;
      speed: string;
      depth: string;
      note: string;
    }[] = [];
    let s = 1;
    proto.push({
      step: s++,
      drill: "Round Drill 1.8 mm",
      speed: "1500-2000 RPM",
      depth: "Mark site",
      note: `${dm.series} Series (${dm.color}). Mark osteotomy.`,
    });
    proto.push({
      step: s++,
      drill: "Lindemann Drill",
      speed: "800-1200 RPM",
      depth: "Working length",
      note: "Open cortical bone. Copious irrigation.",
    });
    proto.push({
      step: s++,
      drill: "Pilot Drill 2.0 mm",
      speed: "800-1000 RPM",
      depth: "Working length",
      note: "Verify direction with paralleling pin.",
    });
    proto.push({
      step: s++,
      drill: `Twist Drill ${dm.twist} mm`,
      speed: "800-1000 RPM",
      depth: "Working length",
      note: `${dm.series} Series (${dm.color}). Check depth gauge.`,
    });
    proto.push({
      step: s++,
      drill: `Conical Reamer ${dm.series}`,
      speed: "500-800 RPM",
      depth: "Working length",
      note: `Series ${dm.series} reamer for ${d}mm implant.`,
    });
    if (isHardBone) {
      proto.push({
        step: s++,
        drill: `Tap ${dm.series}`,
        speed: "15-20 RPM",
        depth: "Full depth",
        note: "Dense bone only (D1/D2). Pre-tap for easier insertion.",
      });
    }
    proto.push({
      step: s++,
      drill: `Ankylos C/X Implant (${d}mm)`,
      speed: "25-30 RPM",
      depth: "Final position",
      note: `${dm.series} Series (${dm.color}). Insert at 25-35 Ncm.`,
    });
    return proto;
  }

  // ── Osstem systems (ET III NH, MS, SS III, TS III, TS IV) ──
  if (brand === "Osstem") {
    const depthStr = length ? `${length}` : "Working length";
    const proto: {
      step: number;
      drill: string;
      speed: string;
      depth: string;
      note: string;
    }[] = [];
    let s = 1;

    if (system === "TS IV") {
      // TS IV: Ultra-soft bone — simplified fixed protocols
      const TS_IV: Record<number, number[]> = {
        4.0: [2.2, 3.5],
        4.5: [2.2, 2.7, 3.5, 4.0],
        5.0: [2.2, 2.7, 3.5, 4.5],
      };
      const seq = TS_IV[d] || TS_IV[4.0] || [2.2, 3.5];
      for (const dd of seq) {
        const label = dd === 2.2 ? "Pilot Drill 2.2mm" : `Drill ${dd}mm`;
        const note =
          dd === 2.2
            ? "Initial pilot drill."
            : "Under-sized for maximum primary stability in soft bone.";
        proto.push({
          step: s++,
          drill: label,
          speed: dd <= 2.2 ? "800 RPM" : "600 RPM",
          depth: depthStr,
          note,
        });
      }
      proto.push({
        step: s++,
        drill: `TS IV Implant (${d}mm)`,
        speed: "20-30 RPM",
        depth: depthStr,
        note: `${d}mm${length ? ` x ${length}mm` : ""} — Ultra-soft bone design. Place at bone level. ~40 Ncm.`,
      });
      return proto;
    }

    // Standard Osstem protocol (shared by ET III NH, MS, SS III, TS III)
    const OSSTEM: Record<
      number,
      { D1: (number | string)[]; D2: number[]; D3: number[]; D4: number[] }
    > = {
      3.5: {
        D1: [2.2, 3.0, 3.5, "3.5_cortical"],
        D2: [2.2, 3.0, 3.5],
        D3: [2.2, 3.0],
        D4: [2.2, 3.0],
      },
      4.0: {
        D1: [2.2, 3.5, 4.0, "4.0_cortical"],
        D2: [2.2, 3.5, 4.0],
        D3: [2.2, 3.5],
        D4: [2.2, 3.5],
      },
      4.5: {
        D1: [2.2, 3.5, 4.0, 4.5, "4.5_cortical"],
        D2: [2.2, 3.5, 4.0, 4.5],
        D3: [2.2, 3.5, 4.0],
        D4: [2.2, 3.5, 4.0],
      },
      5.0: {
        D1: [2.2, 3.5, 4.5, 5.0, "5.0_cortical"],
        D2: [2.2, 3.5, 4.5, 5.0],
        D3: [2.2, 3.5, 4.5],
        D4: [2.2, 3.5, 4.5],
      },
      5.5: {
        D1: [2.2, 3.5, 5.0, 5.5, "5.5_cortical"],
        D2: [2.2, 3.5, 5.0, 5.5],
        D3: [2.2, 3.5, 5.0],
        D4: [2.2, 3.5, 5.0],
      },
    };
    const diaProto = OSSTEM[d] || OSSTEM[4.0];
    const bKey = boneType as "D1" | "D2" | "D3" | "D4";
    const seq = diaProto[bKey] || diaProto.D2;

    for (const entry of seq) {
      const isCortical =
        typeof entry === "string" && entry.includes("_cortical");
      const drillD = isCortical
        ? parseFloat((entry as string).replace("_cortical", ""))
        : (entry as number);
      if (isCortical) {
        proto.push({
          step: s++,
          drill: `Cortical Drill ${drillD}mm`,
          speed: "300 RPM",
          depth: "Coronal ONLY",
          note: "Cortical widening in hard bone (D1) only — NOT full osteotomy depth.",
        });
      } else {
        const label =
          drillD === 2.2 ? "Pilot Drill 2.2mm" : `Drill ${drillD}mm`;
        let note =
          drillD === 2.2 ? "Initial pilot drill." : "Sequential widening.";
        if (isSoftBone && entry === seq[seq.length - 1])
          note =
            "Under-sized preparation — skip final drill for primary stability.";
        proto.push({
          step: s++,
          drill: label,
          speed: drillD <= 2.2 ? "800 RPM" : "600 RPM",
          depth: depthStr,
          note,
        });
      }
    }

    let placementNote = `${d}mm${length ? ` x ${length}mm` : ""} — `;
    if (boneType === "D2") placementNote += "Place 1mm subcrestal. ~40 Ncm.";
    else if (boneType === "D3" || boneType === "D4")
      placementNote += "Place at bone level. ~40 Ncm.";
    else placementNote += "~40 Ncm.";
    proto.push({
      step: s++,
      drill: `${system} Implant (${d}mm)`,
      speed: "20-30 RPM",
      depth: depthStr,
      note: placementNote,
    });
    return proto;
  }

  // ── Bredent SKY systems ──
  if (brand === "Bredent") {
    const depthVal = (length || 0) + 0.7;
    const depthStr = length ? `${depthVal}` : "Working length + 0.7";
    const implantDepth = length ? `${length}` : "Working length";
    const isD1 = boneType === "D1";
    const isD4 = boneType === "D4";
    const proto: {
      step: number;
      drill: string;
      speed: string;
      depth: string;
      note: string;
    }[] = [];
    let s = 1;

    if (system === "Copa Sky") {
      // copaSKY: Ultra-short — Pilot → Final → Implant
      proto.push({
        step: s++,
        drill: "Pilot Drill 2.0mm",
        speed: "800-1000 RPM",
        depth: depthStr,
        note: "copaSKY ultra-short. Precise axial alignment critical.",
      });
      proto.push({
        step: s++,
        drill: `Final Drill ${d}mm`,
        speed: "300 RPM",
        depth: depthStr,
        note: `Final drill to implant diameter ${d}mm.`,
      });
      proto.push({
        step: s++,
        drill: `copaSKY Implant (${d}mm)`,
        speed: "15-25 RPM",
        depth: implantDepth,
        note: `${d}mm${length ? ` x ${length}mm` : ""} — Ultra-short. Maintain strict axial alignment.`,
      });
      return proto;
    }

    if (system === "Mini 2 Sky") {
      // miniSKY: Pilot → Twist → Final → Implant (no crestal)
      proto.push({
        step: s++,
        drill: "Pilot Drill 2.0mm",
        speed: "800-1000 RPM",
        depth: depthStr,
        note: "Establish osteotomy direction.",
      });
      proto.push({
        step: s++,
        drill: "Twist Drill 2.25mm",
        speed: "800-1000 RPM",
        depth: depthStr,
        note: "Verify direction with paralleling pin.",
      });
      const fRpm = isD4 ? "50 RPM (anticlockwise)" : "300 RPM";
      const fNote = isD4
        ? "Anticlockwise for bone condensation (D4)."
        : `Final drill to ${d}mm.`;
      proto.push({
        step: s++,
        drill: `Final Drill ${d}mm`,
        speed: fRpm,
        depth: depthStr,
        note: fNote,
      });
      proto.push({
        step: s++,
        drill: `miniSKY Implant (${d}mm)`,
        speed: "15-25 RPM",
        depth: implantDepth,
        note: `${d}mm${length ? ` x ${length}mm` : ""} — Self-cutting, no tap required. 25-45 Ncm.`,
      });
      return proto;
    }

    // narrowSKY, blueSKY, classicSKY — common pattern
    const sysLabel =
      system === "Narrow Sky"
        ? "narrowSKY"
        : system === "Blue Sky"
          ? "blueSKY"
          : "classicSKY";
    proto.push({
      step: s++,
      drill: "Pilot Drill 2.0mm",
      speed: "800-1000 RPM",
      depth: depthStr,
      note: "Establish osteotomy direction. Copious irrigation.",
    });
    proto.push({
      step: s++,
      drill: "Twist Drill 2.8mm",
      speed: "800-1000 RPM",
      depth: depthStr,
      note: "Verify with paralleling pin.",
    });
    const fRpm = isD4 ? "50 RPM (anticlockwise)" : "300 RPM";
    const fNote = isD4
      ? "Anticlockwise for bone condensation (D4)."
      : isD1
        ? `Full depth — ${d}mm.`
        : `Final drill ${d}mm.`;
    proto.push({
      step: s++,
      drill: `Final Drill ${d}mm`,
      speed: fRpm,
      depth: depthStr,
      note: fNote,
    });
    // Crestal Drill: D2-D4 only (NOT for D1)
    if (!isD1) {
      proto.push({
        step: s++,
        drill: `Crestal Drill ${d}mm`,
        speed: "300 RPM",
        depth: "Full insertion",
        note: `FULL insertion crestal preparation for ${d}mm implant.`,
      });
    }
    proto.push({
      step: s++,
      drill: `${sysLabel} Implant (${d}mm)`,
      speed: "15-25 RPM",
      depth: implantDepth,
      note: `${d}mm${length ? ` x ${length}mm` : ""} — Self-cutting, no tap required. 25-45 Ncm.`,
    });
    return proto;
  }

  // ── Cowellmedi INNO systems ──
  if (brand === "Cowellmedi") {
    const depthStr = length ? `${length}` : "Working length";
    const proto: {
      step: number;
      drill: string;
      speed: string;
      depth: string;
      note: string;
    }[] = [];
    let s = 1;
    proto.push({
      step: s++,
      drill: "Round Drill 1.8mm",
      speed: "1200-1500 RPM",
      depth: "Mark site",
      note: "Mark osteotomy site.",
    });

    if (system === "INNO Submerged") {
      const SUBMERGED_DRILLS = [2.0, 2.8, 3.2, 3.6, 4.2, 4.8];
      const FINAL: Record<number, number> = {
        3.5: 3.2,
        4.0: 3.6,
        4.5: 4.2,
        5.0: 4.8,
        6.0: 4.8,
      };
      const UNDERPREP: Record<number, number> = {
        3.5: 2.8,
        4.0: 3.2,
        4.5: 3.6,
        5.0: 4.2,
        6.0: 4.2,
      };
      const finalDrill = FINAL[d] || 4.2;
      const underprepStop = UNDERPREP[d] || 3.6;

      proto.push({
        step: s++,
        drill: "Pilot Drill 2.0mm",
        speed: "800-1200 RPM",
        depth: depthStr,
        note: "Establish osteotomy. Copious irrigation.",
      });

      if (isHardBone) {
        const intermediates = SUBMERGED_DRILLS.filter(
          (x) => x > 2.0 && x <= finalDrill,
        );
        for (const dd of intermediates) {
          const label =
            dd === finalDrill ? `Final Drill ${dd}mm` : `Drill ${dd}mm`;
          const rpm = dd === finalDrill ? "≤300 RPM" : "800-1200 RPM";
          proto.push({
            step: s++,
            drill: label,
            speed: rpm,
            depth: depthStr,
            note:
              dd === finalDrill
                ? "Final diameter reached."
                : "Sequential widening.",
          });
        }
        proto.push({
          step: s++,
          drill: `Countersink ${d}mm`,
          speed: "≤300 RPM",
          depth: "Cortical",
          note:
            boneType === "D1"
              ? "Mandatory — dense cortical bone (D1)."
              : "If cortical bone is thick.",
        });
        if (boneType === "D1") {
          proto.push({
            step: s++,
            drill: `Bone Tap ${d}mm`,
            speed: "15-20 RPM",
            depth: depthStr,
            note: "Optional — dense cortical bone (D1) only.",
          });
        }
      } else {
        const intermediates = SUBMERGED_DRILLS.filter(
          (x) => x > 2.0 && x <= underprepStop,
        );
        for (const dd of intermediates) {
          proto.push({
            step: s++,
            drill: `Drill ${dd}mm`,
            speed: "800-1200 RPM",
            depth: depthStr,
            note: "Under-preparation for primary stability.",
          });
        }
      }
      proto.push({
        step: s++,
        drill: `INNO Submerged Implant (${d}mm)`,
        speed: "20-30 RPM",
        depth: depthStr,
        note: `${d}mm${length ? ` x ${length}mm` : ""} — Grade 4 Ti, SLA Surface. 25-45 Ncm.`,
      });
    } else {
      // INNO Submerged Narrow
      proto.push({
        step: s++,
        drill: "Pilot Drill 2.0mm",
        speed: "800-1200 RPM",
        depth: depthStr,
        note: "Establish osteotomy. Copious irrigation.",
      });
      if (isHardBone) {
        proto.push({
          step: s++,
          drill: "Drill 2.8mm",
          speed: "800-1200 RPM",
          depth: depthStr,
          note: "Sequential widening.",
        });
        if (d > 2.8) {
          proto.push({
            step: s++,
            drill: `Final Drill ${d}mm`,
            speed: "≤300 RPM",
            depth: depthStr,
            note: "Final diameter reached.",
          });
        }
      } else {
        proto.push({
          step: s++,
          drill: "Drill 2.8mm",
          speed: "800-1200 RPM",
          depth: depthStr,
          note: "Under-preparation — skip final drill for stability.",
        });
      }
      proto.push({
        step: s++,
        drill: `INNO Narrow Implant (${d}mm)`,
        speed: "20-30 RPM",
        depth: depthStr,
        note: `${d}mm${length ? ` x ${length}mm` : ""} — Narrow Body. 25-45 Ncm. Avoid high occlusal load.`,
      });
    }
    return proto;
  }

  // ── B&B Dental systems ──
  if (brand === "B&B Dental") {
    const depthVal = (length || 0) + 0.5;
    const depthStr = `${depthVal}`;
    const standardDrills = [3.0, 3.5, 4.0, 4.5, 5.0];
    const proto: {
      step: number;
      drill: string;
      speed: string;
      depth: string;
      note: string;
    }[] = [];
    let s = 1;
    const COUNTERSINK: Record<number, string> = {
      3.5: "NECK-334",
      3.75: "NECK-334",
      4.0: "NECK-354",
      4.5: "NECK-455",
      5.0: "NECK-455",
    };

    if (system === "Dura-Vit Slim") {
      proto.push({
        step: s++,
        drill: "Pilot Drill 2.1mm",
        speed: "800-1000 RPM",
        depth: depthStr,
        note: "Initial osteotomy.",
      });
      proto.push({
        step: s++,
        drill: "Drill 3.0mm",
        speed: "800-1000 RPM",
        depth: depthStr,
        note: "Sequential widening.",
      });
      if (isHardBone && d > 3.0) {
        proto.push({
          step: s++,
          drill: `Final Drill ${d}mm`,
          speed: "800-1000 RPM",
          depth: depthStr,
          note: "Dense bone — drill to full diameter.",
        });
      } else if (!isHardBone && d > 3.0) {
        proto.push({
          step: s++,
          drill: "Drill 3.2mm (Optional)",
          speed: "800-1000 RPM",
          depth: depthStr,
          note: "Optional in soft bone.",
        });
      }
      proto.push({
        step: s++,
        drill: `Implant ${d}mm${length ? ` x ${length}mm` : ""}`,
        speed: "25-35 RPM",
        depth: length ? `${length}` : depthStr,
        note: "Dura-Vit Slim placement.",
      });
      return proto;
    }
    if (system === "Wide Line") {
      const allDrills = [
        ...standardDrills.filter((x) => x < d),
        ...[5.5, 6.0].filter((x) => x <= d && x > 5.0),
      ];
      proto.push({
        step: s++,
        drill: "Pilot Drill 2.1mm",
        speed: "800-1000 RPM",
        depth: depthStr,
        note: "Initial osteotomy.",
      });
      for (const dd of allDrills) {
        proto.push({
          step: s++,
          drill: `Drill ${dd}mm`,
          speed: "800-1000 RPM",
          depth: depthStr,
          note: dd === d ? "Final drill." : "Sequential widening.",
        });
      }
      if (!allDrills.includes(d))
        proto.push({
          step: s++,
          drill: `Final Drill ${d}mm`,
          speed: "800-1000 RPM",
          depth: depthStr,
          note: "Final drill.",
        });
      proto.push({
        step: s++,
        drill: `Implant ${d}mm${length ? ` x ${length}mm` : ""}`,
        speed: "25-35 RPM",
        depth: length ? `${length}` : depthStr,
        note: "Wide Line placement.",
      });
      return proto;
    }
    // EV Line, 3P, 3P Long
    const drillsBelow = standardDrills.filter((x) => x < d);
    proto.push({
      step: s++,
      drill: "Pilot Drill 2.1mm",
      speed: "800-1000 RPM",
      depth: depthStr,
      note: "Initial osteotomy.",
    });
    for (const dd of drillsBelow) {
      proto.push({
        step: s++,
        drill: `Drill ${dd}mm`,
        speed: "800-1000 RPM",
        depth: depthStr,
        note: "Sequential widening.",
      });
    }
    if (isHardBone) {
      proto.push({
        step: s++,
        drill: `Final Drill ${d}mm`,
        speed: "800-1000 RPM",
        depth: depthStr,
        note: "Dense bone — full diameter.",
      });
      const cs = COUNTERSINK[d] || `NECK-${d}`;
      proto.push({
        step: s++,
        drill: `Countersink ${cs}`,
        speed: "500-800 RPM",
        depth: "Collar depth",
        note: "Dense bone only (D1/D2).",
      });
    } else {
      if (drillsBelow.length > 0)
        proto[proto.length - 1].note =
          "Final drill (undersized for soft bone).";
      if (system === "3P" || system === "3P Long") {
        proto.push({
          step: s++,
          drill: `Compactor ${d}mm`,
          speed: "50-100 RPM",
          depth: depthStr,
          note: "Condense soft bone (D3/D4).",
        });
      }
    }
    proto.push({
      step: s++,
      drill: `Implant ${d}mm${length ? ` x ${length}mm` : ""}`,
      speed: "25-35 RPM",
      depth: length ? `${length}` : depthStr,
      note: `${system} placement.`,
    });
    return proto;
  }

  // ── ZimVie TSX specific protocol (Dual Kit: Driva Gold + Original) ──
  if (brand === "Zimmer" && system === "TSX") {
    const depthStr = length ? `${length}` : "Working length";
    const isDense = boneType === "D1" || boneType === "D2";
    const boneClass = isDense ? "dense" : "soft";
    const TSX_DRILLS: Record<
      string,
      { soft: string[] | null; dense: string[] }
    > = {
      "3.1": {
        soft: ["pilot", "2.3"],
        dense: ["pilot", "2.3", "2.4/2.8 step"],
      },
      "3.7": { soft: ["2.3", "2.8"], dense: ["2.3", "2.8", "3.4/2.8 step"] },
      "4.1": {
        soft: ["2.3", "2.8", "3.4/2.8"],
        dense: ["2.3", "2.8", "3.4/2.8", "3.8/3.4 step"],
      },
      "4.7": {
        soft: ["2.3", "2.8", "3.4/2.8", "3.8"],
        dense: ["2.3", "2.8", "3.4/2.8", "3.8", "4.4/3.8 step"],
      },
      "5.4": {
        soft: null,
        dense: ["2.3", "2.8", "3.4/2.8", "3.8", "4.4/3.8", "5.1/4.4 step"],
      },
      "6.0": {
        soft: ["2.3", "2.8", "3.4/2.8", "3.8", "4.4/3.8", "5.1"],
        dense: [
          "2.3",
          "2.8",
          "3.4/2.8",
          "3.8",
          "4.4/3.8",
          "5.1",
          "5.7/5.1 step",
        ],
      },
    };
    const GOLD: Record<string, string> = {
      pilot: "0201G",
      "2.3": "TSV23G",
      "2.8": "TSV28G",
      "3.4/2.8": "TSV34D28G",
      "3.4/2.8 step": "TSV34D28G",
      "3.8": "TSV38G",
      "3.8/3.4 step": "TSV38D34G",
      "4.4/3.8": "TSV44D38G",
      "4.4/3.8 step": "TSV44D38G",
      "5.1": "TSV51G",
      "5.1/4.4 step": "TSV51D44G",
      "5.7/5.1 step": "TSV57D51G",
      "2.4/2.8 step": "EZT28D24G",
    };
    const ORIG: Record<string, string> = {
      pilot: "0201DSN",
      "2.3": "SV2.3DN",
      "2.8": "SV2.8DN",
      "3.4/2.8": "TSV3DN",
      "3.4/2.8 step": "TSV3DN",
      "3.8": "SV3.8DN",
      "3.8/3.4 step": "TSV3.8DN",
      "4.4/3.8": "TSV4DN",
      "4.4/3.8 step": "TSV4DN",
      "5.1": "SV5.1DN",
      "5.1/4.4 step": "TSV5.1DN",
      "5.7/5.1 step": "TSV6DN",
      "2.4/2.8 step": "ZOP28DN",
    };
    const diaKey = `${d}`;
    const diaData = TSX_DRILLS[diaKey];
    if (!diaData) return [];
    const sequence = boneClass === "soft" ? diaData.soft : diaData.dense;
    if (sequence === null) {
      return [
        {
          step: 1,
          drill: "No soft bone protocol available",
          speed: "—",
          depth: "—",
          note: `No D3/D4 protocol for ${diaKey}mm TSX. Use clinician judgment.`,
        },
      ];
    }
    const buildKit = (codes: Record<string, string>, kitName: string) => {
      const steps: {
        step: number;
        drill: string;
        speed: string;
        depth: string;
        note: string;
      }[] = [];
      steps.push({ step: 0, drill: kitName, speed: "", depth: "", note: "" });
      let s = 1;
      for (const desc of sequence) {
        const code = codes[desc] || desc;
        const isPilot = desc.includes("pilot");
        const isStep = desc.includes("step");
        const drillDia = isPilot
          ? "2.1/1.6mm"
          : desc.replace(" step", "") + "mm";
        const rpm = isPilot ? "800-1500 RPM" : "600-800 RPM";
        const label = isPilot
          ? `Pilot ${code} (${drillDia})`
          : isStep
            ? `Step Drill ${code} (${drillDia})`
            : `Drill ${code} (${drillDia})`;
        const note = isPilot
          ? "Tapered pilot drill."
          : isStep
            ? "Final step drill (dense bone)."
            : "Sequential osteotomy.";
        steps.push({
          step: s++,
          drill: label,
          speed: rpm,
          depth: depthStr,
          note,
        });
      }
      steps.push({
        step: s++,
        drill: `TSX Implant (${d}mm)`,
        speed: "≤30 RPM",
        depth: depthStr,
        note: `${d}mm${length ? ` x ${length}mm` : ""} — ≤90 Ncm.`,
      });
      return steps;
    };
    return [
      ...buildKit(GOLD, "Driva Gold Series Drills"),
      ...buildKit(ORIG, "Driva Drills (Original)"),
    ];
  }

  // Base protocol varies by diameter and bone density
  const protocol: {
    step: number;
    drill: string;
    speed: string;
    depth: string;
    note: string;
  }[] = [];
  let stepNum = 1;

  // Step 1: Pilot Drill (universal)
  protocol.push({
    step: stepNum++,
    drill: "Pilot Drill (2.0mm)",
    speed: "800-1000 RPM",
    depth: "Full depth",
    note: "Mark osteotomy site. Use copious irrigation.",
  });

  // Step 2: Twist Drill
  protocol.push({
    step: stepNum++,
    drill: "Twist Drill (2.0mm)",
    speed: "800 RPM",
    depth: "Working length",
    note: "Verify direction with paralleling pin.",
  });

  // Step 3+: Sequential widening based on implant diameter
  if (d >= 3.0) {
    protocol.push({
      step: stepNum++,
      drill: `Drill ${brand === "Straumann" ? "BL" : ""} 2.2mm`,
      speed: "600-800 RPM",
      depth: "Working length",
      note: isHardBone
        ? "Use intermittent drilling with irrigation."
        : "Light pressure for soft bone.",
    });
  }
  if (d >= 3.3) {
    protocol.push({
      step: stepNum++,
      drill: `Drill 2.8mm`,
      speed: "600-800 RPM",
      depth: "Working length",
      note: "Check paralleling pin alignment.",
    });
  }
  if (d >= 3.5) {
    protocol.push({
      step: stepNum++,
      drill: `Drill 3.2mm`,
      speed: "500-800 RPM",
      depth: "Working length",
      note: isSoftBone
        ? "Skip countersink for bone condensation."
        : "Standard sequence.",
    });
  }
  if (d >= 4.0) {
    protocol.push({
      step: stepNum++,
      drill: `Drill 3.5mm`,
      speed: "500-800 RPM",
      depth: "Working length",
      note: isHardBone ? "May require pre-tapping." : "Proceed with insertion.",
    });
  }
  if (d >= 4.5) {
    protocol.push({
      step: stepNum++,
      drill: `Drill 4.0mm`,
      speed: "500 RPM",
      depth: "Working length",
      note: "Final widening drill.",
    });
  }
  if (d >= 5.0) {
    protocol.push({
      step: stepNum++,
      drill: `Drill 4.5mm`,
      speed: "500 RPM",
      depth: "Working length",
      note: "Wide platform preparation.",
    });
  }

  // Countersink (conditional)
  if (isHardBone && d >= 3.5) {
    protocol.push({
      step: stepNum++,
      drill: `Countersink (${d}mm)`,
      speed: "500 RPM",
      depth: "1-2mm",
      note: "Crestal bone preparation. Only for D1/D2 bone.",
    });
  }

  // Bone Tap (D1 only)
  if (boneType === "D1") {
    protocol.push({
      step: stepNum++,
      drill: `Bone Tap (${d}mm)`,
      speed: "15-20 RPM",
      depth: "Full depth",
      note: "Required for D1 dense cortical bone.",
    });
  }

  // Implant Placement
  protocol.push({
    step: stepNum++,
    drill: `${system} Implant (${d}mm)`,
    speed: "15-25 RPM",
    depth: "Final position",
    note: `Insert at 25-35 Ncm. Target ISQ > 65. ${isSoftBone ? "Under-prepare by 1 step for primary stability." : ""}`,
  });

  return protocol;
}

export default function CaseImplantPlanning({
  procedureId,
  isOwner,
  userRole,
  torqueValues,
  procedureStatus,
  procedureType,
  medicalAssessment,
  patientName,
  patientId,
  procedureDate,
  teethPresent,
  missingTeeth,
  edentulousSiteMeasurements,
  defaultOcclusocervical,
  defaultMesiodistal,
  onBridgeConfirmed,
  onPlanUpdated,
  sitePlan,
}: Props) {
  const [plans, setPlans] = useState<ImplantPlanItem[]>([]);
  const [systems, setSystems] = useState<ImplantSystem[]>([]);
  const [toothRecs, setToothRecs] = useState<Record<string, any>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  /** One-shot tooth pre-selection when opening the Add-Implant modal from a "Pending" card. */
  const [pendingPreset, setPendingPreset] = useState<string | undefined>(
    undefined,
  );
  const [expandedProtocol, setExpandedProtocol] = useState<number | null>(null);
  // iter-351: Revision comparison modal — tapping any historical tile in
  // Implant Planning opens a side-by-side compare vs the current active
  // revision.
  const [compareState, setCompareState] = useState<{
    open: boolean;
    site: string | number;
    historical: ComparisonRevision | null;
    active: ComparisonRevision | null;
  }>({ open: false, site: "", historical: null, active: null });
  // Bridge prompt — surfaced after a save reveals a new pontic between implants.
  const [bridgePrompt, setBridgePrompt] = useState<BridgeCandidate | null>(
    null,
  );
  const [bridgeMaterialFor, setBridgeMaterialFor] =
    useState<BridgeCandidate | null>(null);

  // Editable: students until Phase 2 approved; supervisors/incharge at all stages.
  // Hard-locked once the case is `completed` — no role can edit a closed treatment.
  const editableStatuses = [
    "draft",
    "pending_phase1",
    "phase1_approved",
    "pending_phase2",
  ];
  const isCaseCompleted = procedureStatus === "completed";
  const isStudentEdit =
    isOwner &&
    userRole === "student" &&
    (!procedureStatus || editableStatuses.includes(procedureStatus));
  const isFacultyEdit =
    userRole === "supervisor" || userRole === "implant_incharge";
  const canEdit = !isCaseCompleted && (isStudentEdit || isFacultyEdit);
  // iter-249: once Phase 2 surgery is performed, adding NEW implant
  // positions no longer makes clinical sense (the surgery is already
  // done with the existing positions). We hide both entry points to
  // the Add modal — the "Add Implant Position" button and the
  // "Pending Implant Selection" chips — and disable deletion of
  // existing positions. Editing existing positions remains allowed
  // for faculty record corrections.
  const phase2Done =
    !!procedureStatus && !editableStatuses.includes(procedureStatus);
  const canAddImplant = canEdit && !phase2Done;
  const canDeleteImplant = canEdit && !phase2Done;
  // Drilling protocol is hidden during Phase 1 (Step 2/4, 3/4) and unlocked in Phase 2+
  const showDrillingProtocol = !isPhase1Status(procedureStatus);

  // iter-Jun-2026 (v6): Zygoma/Pterygoid workflow state for Phase 2
  // implant selector. `zygConfig` is the Phase 1 configuration string,
  // `convLocations` the pre-selected FDI codes for conventional implants in
  // mixed cases.
  const [zygConfig, setZygConfig] = useState<string>("");
  const [convLocations, setConvLocations] = useState<string[]>([]);
  const ZYG_PROCEDURE_TYPES = new Set<string>([
    "Quad Zygoma Implants",
    "Zygoma and Pterygoid Implants",
    "Pterygoid and Conventional Implants",
    "Zygoma and Conventional Implants",
    "Zygoma, Pterygoid and Conventional Implants",
  ]);
  const isZygCase = !!procedureType && ZYG_PROCEDURE_TYPES.has(procedureType);

  const checkImplantPlansComplete = useCallback(
    (plansList: ImplantPlanItem[]) => {
      if (!plansList || plansList.length === 0) return false;
      const allValid = plansList.every(
        (p) => !!p.system && !!p.diameter && !!p.length,
      );
      if (!allValid) return false;
      if (!isZygCase && missingTeeth && missingTeeth.length > 0) {
        const positionsWithPlan = new Set(
          plansList.map((p) => String(p.position)),
        );
        const allMissingCovered = missingTeeth.every((t) =>
          positionsWithPlan.has(String(t)),
        );
        if (!allMissingCovered) return false;
      }
      return true;
    },
    [isZygCase, missingTeeth],
  );

  const [survivalReview, setSurvivalReview] = useState<any | null>(null);

  const loadData = useCallback(async () => {
    try {
      // iter-Feb-2026: Zygoma/Pterygoid procedure types fetch the "advanced"
      // implant catalog (Refirm Z-Series + P-Series). Mixed cases (that
      // combine advanced + conventional implants) fetch ALL systems so the
      // operator can plan both advanced anchor implants and anterior
      // conventional implants from a single picker.
      const PURE_ADVANCED = new Set([
        "Quad Zygoma Implants",
        "Zygoma and Pterygoid Implants",
      ]);
      const MIXED = new Set([
        "Pterygoid and Conventional Implants",
        "Zygoma and Conventional Implants",
        "Zygoma, Pterygoid and Conventional Implants",
      ]);
      let systemsQs = "";
      if (procedureType) {
        if (MIXED.has(procedureType)) {
          systemsQs = "?implant_type=all";
        } else if (PURE_ADVANCED.has(procedureType)) {
          systemsQs = "?implant_type=advanced";
        }
      }
      const [planRes, sysRes, toothRes, procRes] = await Promise.allSettled([
        api.get(`/procedures/${procedureId}/implant-plan`),
        api.get(`/implant-library/systems${systemsQs}`),
        api.get("/implant-library/tooth-recommendations"),
        api.get(`/procedures/${procedureId}`),
      ]);
      if (planRes.status === "fulfilled") {
        const loadedPlans = planRes.value.data.implant_plans || [];
        setPlans(loadedPlans);
        onPlanUpdated?.(loadedPlans, checkImplantPlansComplete(loadedPlans));
      }
      if (sysRes.status === "fulfilled") setSystems(sysRes.value.data || []);
      if (toothRes.status === "fulfilled")
        setToothRecs(toothRes.value.data || {});
      // iter-345: load survival review so Implant Planning cards can show
      // Active/Inactive badges + append replacement cards at the bottom.
      if (procRes.status === "fulfilled") {
        setSurvivalReview(procRes.value.data?.phase2_survival_review || null);
        // iter-Jun-2026 (v6): pick up Phase 1 zygoma config + conventional sites
        setZygConfig(procRes.value.data?.zygoma_pterygoid_configuration || "");
        setConvLocations(
          procRes.value.data?.conventional_implant_locations || [],
        );
      }
    } catch (err) {
      console.error("Failed to load implant planning data:", err);
    } finally {
      setLoading(false);
    }
  }, [
    procedureId,
    procedureType,
    missingTeeth,
    checkImplantPlansComplete,
    onPlanUpdated,
  ]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const savePlans = async (newPlans: ImplantPlanItem[]) => {
    setSaving(true);
    try {
      await api.post(`/procedures/${procedureId}/implant-plan`, {
        implants: newPlans,
      });
      setPlans(newPlans);
      onPlanUpdated?.(newPlans, checkImplantPlansComplete(newPlans));
      notify(
        "Saved",
        `Implant plan saved (${newPlans.length} implant${newPlans.length > 1 ? "s" : ""}).`,
      );
    } catch (err: any) {
      notify(
        "Error",
        err.response?.data?.detail || "Failed to save implant plan.",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleAddImplant = (item: ImplantPlanItem) => {
    // ── Phase 1 clinical correlation: gate hard rules before save ──
    const otherPositions = plans
      .filter((_, i) => i !== editingIdx)
      .map((p) => p.position);
    const validation = validateImplantSelection(
      procedureType,
      teethPresent || [],
      otherPositions,
      item.position,
    );
    if (validation.block) {
      notify("Cannot add implant", validation.block);
      return;
    }

    if (editingIdx !== null) {
      const updated = [...plans];
      updated[editingIdx] = item;
      savePlans(updated);
      setEditingIdx(null);
    } else {
      savePlans([...plans, item]);
    }
    setShowAddModal(false);

    // ── Bridge nudge — surface AFTER save so the implant list reflects reality.
    // Only the *new* candidate (one that didn't exist before this add) is shown,
    // to avoid re-prompting on every edit of an already-known bridge case.
    if (
      procedureType === "Multiple Conventional Implants" ||
      procedureType === "Multiple Implants"
    ) {
      const beforeKeys = new Set(
        detectBridgeCandidates(teethPresent || [], otherPositions).map((c) =>
          c.pontics.join(","),
        ),
      );
      const after = detectBridgeCandidates(teethPresent || [], [
        ...otherPositions,
        item.position,
      ]);
      const fresh = after.find((c) => !beforeKeys.has(c.pontics.join(",")));
      if (fresh) setBridgePrompt(fresh);

      // ── Cantilever soft warning — same "fresh-only" rule. Distinct from bridge.
      const beforeCanti = new Set(
        detectCantileverCandidates(teethPresent || [], otherPositions).map(
          (c) => c.pontic,
        ),
      );
      const afterCanti = detectCantileverCandidates(teethPresent || [], [
        ...otherPositions,
        item.position,
      ]);
      const freshCanti = afterCanti.find((c) => !beforeCanti.has(c.pontic));
      if (freshCanti) {
        notify(
          "Cantilever pontic detected",
          `${describeCantileverCandidate(freshCanti)}\n\nConfirm crown-to-implant ratio and occlusal load before proceeding. Cantilevers carry higher biomechanical risk — short cantilever length and balanced occlusion are essential.`,
        );
      }
    }
  };

  const handleDeleteImplant = (idx: number) => {
    Alert.alert(
      "Remove Implant",
      `Remove implant at position ${plans[idx].position}?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: () => {
            const updated = plans.filter((_, i) => i !== idx);
            savePlans(updated);
          },
        },
      ],
    );
  };

  const handleEditImplant = (idx: number) => {
    setEditingIdx(idx);
    setShowAddModal(true);
  };

  const usedPositions = plans.map((p) => p.position);

  // iter-Jun-2026 (v6): Bidirectional mappers between the shared
  // ImplantPlanItem shape and the ZygImplantRow used by ZygomaImplantSelection.
  const plansToZygRows = (list: ImplantPlanItem[]): ZygImplantRow[] =>
    list.map((p) => ({
      implant_type: (p.implant_type as any) || "conventional",
      side: p.side as any,
      tooth_position:
        !p.implant_type || p.implant_type === "conventional"
          ? p.position
          : undefined,
      brand: p.brand,
      system: p.system,
      diameter: p.diameter,
      length: p.length,
      row_label: p.row_label,
    }));
  const zygRowsToPlans = (rows: ZygImplantRow[]): ImplantPlanItem[] => {
    // Deterministic synthetic position codes so each zygoma/pterygoid row
    // has a unique `position` (backend enforces uniqueness + <=10 rows).
    const rightZygCount: number[] = [];
    const leftZygCount: number[] = [];
    const rightPterCount: number[] = [];
    const leftPterCount: number[] = [];
    return rows.map((r) => {
      let position = r.tooth_position || "";
      let row_label = r.row_label || "";
      if (r.implant_type === "zygoma") {
        if (r.side === "Right") {
          rightZygCount.push(1);
          const n = rightZygCount.length;
          position = `ZR${n}`;
          row_label = row_label || `Zygoma Right #${n}`;
        } else if (r.side === "Left") {
          leftZygCount.push(1);
          const n = leftZygCount.length;
          position = `ZL${n}`;
          row_label = row_label || `Zygoma Left #${n}`;
        }
      } else if (r.implant_type === "pterygoid") {
        if (r.side === "Right") {
          rightPterCount.push(1);
          const n = rightPterCount.length;
          position = `PR${n}`;
          row_label = row_label || `Pterygoid Right${n > 1 ? ` #${n}` : ""}`;
        } else if (r.side === "Left") {
          leftPterCount.push(1);
          const n = leftPterCount.length;
          position = `PL${n}`;
          row_label = row_label || `Pterygoid Left${n > 1 ? ` #${n}` : ""}`;
        }
      }
      // Placeholder brand/system/diameter/length for rows in "configure me" state
      // (Quad Zygoma pre-populates 4 empty rows). Backend requires these fields,
      // so we send safe defaults; a completed row will overwrite them.
      return {
        position,
        brand: r.brand || "TBD",
        system: r.system || "TBD",
        diameter:
          typeof r.diameter === "number" ? r.diameter : Number(r.diameter) || 0,
        length:
          typeof r.length === "number" ? r.length : Number(r.length) || 0,
        implant_type: (r.implant_type as any) || "conventional",
        side: (r.side as any) || undefined,
        row_label: row_label || undefined,
      } as ImplantPlanItem;
    });
  };

  if (loading) {
    return (
      <View style={st.loadingBox}>
        <ActivityIndicator size="small" color={THEME.colors.primary} />
        <Text style={st.loadingText}>Loading implant plans...</Text>
      </View>
    );
  }

  // iter-Jun-2026 (v7): Zygoma/Pterygoid procedures render TWO stacked
  // sections: the specialized zygoma/pterygoid picker at top, and — for
  // mixed configurations — the standard FDI-chart conventional flow below.
  // This gives conventional implants the same experience as Single/Multiple
  // Conventional cases while keeping zygoma/pterygoid rows purple.
  const configHasConventional = /conventional/i.test(zygConfig || "");
  const showConventionalSection = !isZygCase || configHasConventional;
  const conventionalOnlyPlans = isZygCase
    ? plans.filter((p) => !p.implant_type || p.implant_type === "conventional")
    : plans;
  const zygOnlyPlans = isZygCase
    ? plans.filter(
        (p) => p.implant_type === "zygoma" || p.implant_type === "pterygoid",
      )
    : [];
  const allowedTeethForModal: string[] | undefined = isZygCase
    ? convLocations
    : missingTeeth;

  return (
    <View style={st.container} data-testid="case-implant-planning">
      <View style={st.header}>
        <View style={st.headerLeft}>
          <Ionicons
            name="medical"
            size={22}
            color={isZygCase ? THEME.colors.purple : THEME.colors.primary}
          />
          <Text accessibilityRole="header" style={st.headerTitle}>
            {isZygCase
              ? "Zygoma / Pterygoid Implant Planning"
              : "Implant Planning"}
          </Text>
        </View>
        <View style={st.badge}>
          <Text style={st.badgeText}>{plans.length}</Text>
        </View>
      </View>

      {/* iter-Jun-2026 (v7): Zygoma/Pterygoid picker (only for the 5 advanced procedure types) */}
      {isZygCase && (
        <ZygomaImplantSelection
          procedureType={procedureType || ""}
          configuration={zygConfig}
          conventionalLocations={convLocations}
          systems={systems as any}
          value={plansToZygRows(zygOnlyPlans)}
          onChange={(rows) => {
            // Rebuild `plans` = (updated zyg/pter rows) + (existing conventional rows).
            const nextZygPlans = zygRowsToPlans(rows);
            savePlans([...nextZygPlans, ...conventionalOnlyPlans]);
          }}
          readOnly={!canEdit || !!saving}
        />
      )}

      {/* iter-Jun-2026 (v7): Section divider — separates zygoma section from
          conventional section in mixed advanced cases. */}
      {isZygCase && showConventionalSection && (
        <View style={st.zygDivider} data-testid="zyg-conventional-divider">
          <View style={st.zygDividerLine} />
          <Text style={st.zygDividerText}>Conventional Implants</Text>
          <View style={st.zygDividerLine} />
        </View>
      )}

      {/* Saved Implant Cards */}
      {plans.map((plan, idx) => {
        // iter-Jun-2026 (v7): In zygoma cases, skip zygoma/pterygoid rows — the
        // dedicated ZygomaImplantSelection above already renders them.
        if (
          isZygCase &&
          (plan.implant_type === "zygoma" || plan.implant_type === "pterygoid")
        )
          return null;
        const rec = toothRecs[plan.position];
        // iter-345: derive Active/Inactive from survival review data.
        const surv = (survivalReview?.implants || {})[String(idx)] || {};
        const isTreatmentEnded = surv?.status === "Treatment Ended";
        const isInactive =
          surv?.status === "Failed" ||
          surv?.status === "Replaced" ||
          isTreatmentEnded;
        // iter-348: per-tile edit/delete/drilling protocol gate — historical
        // (inactive) tiles are read-only regardless of the case-wide `canEdit`.
        const tileEditable = canEdit && !isInactive;
        // iter-350: build the full revision chain per site so R0 → R1 → R2 …
        // are all rendered grouped together, oldest-first (user pick Q1-a).
        const chainArr: any[] = Array.isArray(surv?.replacement?.chain)
          ? surv.replacement.chain
          : [];
        const hasActiveReplacement =
          surv?.status === "Replaced" && surv?.replacement;
        // Total revisions = R0 + chain items + current active (if any)
        const siteRevisionCount =
          1 + chainArr.length + (hasActiveReplacement ? 1 : 0);
        const showRevisionChips = siteRevisionCount > 1;
        // iter-351: helpers to build ComparisonRevision objects for the
        // side-by-side modal. Defined per-site inside render so they close
        // over `plan`, `surv`, `chainArr`, etc.
        const buildActiveRev = (): ComparisonRevision | null => {
          if (!hasActiveReplacement) return null;
          const repl = surv.replacement;
          const revNum = repl.revision_number || chainArr.length + 1;
          const brand =
            repl.brand || (repl.system || "").split(" — ")[0] || "System";
          const systemName =
            repl.system_name ||
            (repl.system || "").split(" — ")[1] ||
            repl.system ||
            "";
          return {
            label: `R${revNum}`,
            isActive: true,
            tooth: repl.tooth_number || plan.position,
            brand,
            system: systemName,
            diameter: repl.diameter,
            length: repl.length,
            bone_type: repl.bone_type,
            insertion_torque_ncm: repl.insertion_torque_ncm,
            isq: repl.isq,
            placement_date: repl.placement_date,
            procedure_type: repl.procedure_type,
            prosthetic_component: repl.prosthetic_component,
            lot_number: repl.lot_number,
          };
        };
        const buildR0Rev = (): ComparisonRevision => ({
          label: "R0",
          isActive: false,
          tooth: plan.position,
          brand: plan.brand,
          system: plan.system,
          diameter: plan.diameter,
          length: plan.length,
          bone_type: plan.bone_type,
          insertion_torque_ncm: (plan as any).insertion_torque_ncm,
          isq: (plan as any).isq,
          placement_date: (plan as any).placement_date,
          lot_number: (plan as any).lot_number,
          failure_reason: surv?.reason,
          failure_date: surv?.failure_date,
        });
        const buildChainRev = (c: any): ComparisonRevision => {
          const revNum = c.revision_number || chainArr.indexOf(c) + 1;
          const brand = c.brand || (c.system || "").split(" — ")[0] || "System";
          const systemName =
            c.system_name || (c.system || "").split(" — ")[1] || c.system || "";
          return {
            label: `R${revNum}`,
            isActive: false,
            tooth: c.tooth_number || plan.position,
            brand,
            system: systemName,
            diameter: c.diameter,
            length: c.length,
            bone_type: c.bone_type,
            insertion_torque_ncm: c.insertion_torque_ncm,
            isq: c.isq,
            placement_date: c.placement_date,
            procedure_type: c.procedure_type,
            prosthetic_component: c.prosthetic_component,
            lot_number: c.lot_number,
            failure_reason: c.failure_reason,
            failure_date: c.failure_date,
          };
        };
        const openCompareR0 = () => {
          const active = buildActiveRev();
          if (!active) return;
          setCompareState({
            open: true,
            site: plan.position,
            historical: buildR0Rev(),
            active,
          });
        };
        const openCompareChain = (c: any) => {
          const active = buildActiveRev();
          if (!active) return;
          setCompareState({
            open: true,
            site: plan.position,
            historical: buildChainRev(c),
            active,
          });
        };
        const openCompareActive = () => {
          const active = buildActiveRev();
          if (!active) return;
          const historical =
            chainArr.length > 0
              ? buildChainRev(chainArr[chainArr.length - 1])
              : buildR0Rev();
          setCompareState({
            open: true,
            site: plan.position,
            historical,
            active,
          });
        };
        return (
          <React.Fragment key={`site-${plan.position}-${idx}`}>
            {/* iter-350: group divider — only rendered when the site has more
                than one revision (Q1-a: group per site, oldest-first). */}
            {showRevisionChips && (
              <View
                style={st.siteGroupHeader}
                data-testid={`site-group-${plan.position}`}
              >
                <View style={st.siteGroupDot} />
                <Text style={st.siteGroupText}>
                  Site #{plan.position} · {siteRevisionCount} revisions
                </Text>
                <View style={st.siteGroupLine} />
              </View>
            )}
            <View
              key={`${plan.position}-${idx}`}
              style={[
                st.implantCard,
                isInactive && st.implantCardInactive,
                isTreatmentEnded && st.implantCardEnded,
                isZygCase && st.zygCenteredCard,
              ]}
              data-testid={`implant-plan-${idx}`}
            >
              <View style={st.implantCardHeader}>
                <View style={st.positionBadge}>
                  <Text style={st.positionText}>{plan.position}</Text>
                </View>
                <ColorStripe
                  brand={plan.brand}
                  system={plan.system}
                  diameter={plan.diameter}
                  active={!isInactive}
                  testID={`implant-plan-stripe-${idx}`}
                />
                <View style={st.implantInfo}>
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 6,
                      flexWrap: "wrap",
                    }}
                  >
                    <Text
                      style={[st.implantTitle, isInactive && st.textMuted]}
                      numberOfLines={2}
                    >
                      {plan.brand} - {plan.system}
                    </Text>
                    {/* iter-350: revision label (R0) — only when the site has multiple revisions (Q2-a). */}
                    {showRevisionChips && (
                      <View
                        style={st.revChip}
                        data-testid={`implant-plan-rev-${idx}`}
                      >
                        <Text style={st.revChipText}>R0</Text>
                      </View>
                    )}
                    <View
                      style={[
                        st.statusChip,
                        isTreatmentEnded
                          ? st.statusChipEnded
                          : isInactive
                            ? st.statusChipInactive
                            : st.statusChipActive,
                      ]}
                      data-testid={`implant-plan-status-${idx}`}
                      testID={`implant-plan-status-${idx}`}
                    >
                      <Text style={st.statusChipText}>
                        {isTreatmentEnded
                          ? "Treatment Ended"
                          : isInactive
                            ? "Inactive"
                            : "Active"}
                      </Text>
                    </View>
                    {!!(plan as any).added_in_phase && (
                    <View style={[st.revChip, { backgroundColor: THEME.colors.primaryLight }]}
                      testID={`implant-plan-added-${idx}`} data-testid={`implant-plan-added-${idx}`}>
                      <Text style={[st.revChipText, { color: THEME.colors.primaryDark }]}>{(plan as any).added_after_phase2 && (plan as any).added_in_phase === 2 ? 'Added after Phase 2' : `Added in Phase ${(plan as any).added_in_phase}`}</Text>
                    </View>
                  )}
                  {!!(plan as any).pending_stage2_verification && (
                    <View style={[st.revChip, { backgroundColor: THEME.colors.warningLight }]}
                      testID={`implant-plan-pending-s2-${idx}`} data-testid={`implant-plan-pending-s2-${idx}`}>
                      <Text style={[st.revChipText, { color: THEME.colors.warning }]}>Pending stage-2 verification</Text>
                    </View>
                  )}
                  </View>
                  <Text style={[st.implantSpecs, isInactive && st.textMuted]}>
                    D: {plan.diameter}mm | L: {plan.length}mm
                    {rec ? ` | ${rec.region}` : ""}
                  </Text>
                  {isInactive && (
                    <Text
                      style={[
                        st.inactiveNote,
                        isTreatmentEnded && {
                          color: THEME.colors.dangerDark,
                          fontWeight: "700",
                        },
                      ]}
                    >
                      {isTreatmentEnded
                        ? `Treatment ended — ${surv?.end_treatment_decision_maker || "decision"}${surv?.end_treatment_reason ? ` · ${surv.end_treatment_reason}` : ""}`
                        : surv?.status === "Replaced"
                          ? "Failed — replaced"
                          : "Failed"}
                      {!isTreatmentEnded && surv?.reason
                        ? ` · ${surv.reason}`
                        : ""}
                    </Text>
                  )}
                </View>
                {plan.risk_level && (
                  <View
                    style={[
                      st.riskBadge,
                      {
                        backgroundColor:
                          plan.risk_level === "Low"
                            ? THEME.colors.successLight
                            : plan.risk_level === "Moderate"
                              ? THEME.colors.warningLight
                              : THEME.colors.dangerLight,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        st.riskBadgeText,
                        {
                          color:
                            plan.risk_level === "Low"
                              ? THEME.colors.success
                              : plan.risk_level === "Moderate"
                                ? THEME.colors.warning
                                : THEME.colors.danger,
                        },
                      ]}
                    >
                      {plan.risk_level}
                    </Text>
                  </View>
                )}
              </View>
              <View style={st.implantDetails}>
                {plan.bone_width && (
                  <Text style={st.detailText}>
                    Bone: {plan.bone_width}mm W x {plan.bone_height}mm H
                  </Text>
                )}
                {plan.bone_type && (
                  <Text style={st.detailText}>Bone Type: {plan.bone_type}</Text>
                )}
                {plan.risk_score !== undefined && plan.risk_score !== null && (
                  <Text style={st.detailText}>
                    Risk Score: {plan.risk_score}/
                    {plan.risk_score > 15 ? 18 : 15}
                  </Text>
                )}
                {torqueValues && torqueValues[idx] !== undefined && (
                  <View
                    style={st.torqueRow}
                    data-testid={`implant-torque-${idx}`}
                  >
                    <Ionicons name="speedometer" size={14} color={THEME.colors.warning} />
                    <Text style={st.torqueText}>
                      Torque:{" "}
                      <Text style={st.torqueValue}>
                        {torqueValues[idx]} Ncm
                      </Text>
                    </Text>
                  </View>
                )}
              </View>
              {tileEditable && (
                <View style={st.implantActions}>
                  <TouchableOpacity accessibilityRole="button"
                    style={st.editBtn}
                    onPress={() => handleEditImplant(idx)}
                    data-testid={`edit-implant-${idx}`}
                  >
                    <Ionicons name="pencil" size={16} color={THEME.colors.primary} />
                    <Text style={st.editBtnText}>Edit</Text>
                  </TouchableOpacity>
                  {canDeleteImplant && (
                    <TouchableOpacity accessibilityRole="button"
                      style={st.deleteBtn}
                      onPress={() => handleDeleteImplant(idx)}
                      data-testid={`delete-implant-${idx}`}
                    >
                      <Ionicons
                        name="trash-outline"
                        size={16}
                        color={THEME.colors.danger}
                      />
                      <Text style={st.deleteBtnText}>Remove</Text>
                    </TouchableOpacity>
                  )}
                  {showDrillingProtocol && (
                    <TouchableOpacity accessibilityRole="button"
                      style={st.protocolBtn}
                      onPress={() =>
                        setExpandedProtocol(
                          expandedProtocol === idx ? null : idx,
                        )
                      }
                      data-testid={`protocol-btn-${idx}`}
                    >
                      <Ionicons name="construct" size={16} color={THEME.colors.primary} />
                      <Text style={st.protocolBtnText}>Drilling Protocol</Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}
              {!tileEditable && !isInactive && (
                <View style={st.implantActions}>
                  {showDrillingProtocol && (
                    <TouchableOpacity accessibilityRole="button"
                      style={st.protocolBtn}
                      onPress={() =>
                        setExpandedProtocol(
                          expandedProtocol === idx ? null : idx,
                        )
                      }
                      data-testid={`protocol-btn-${idx}`}
                    >
                      <Ionicons name="construct" size={16} color={THEME.colors.primary} />
                      <Text style={st.protocolBtnText}>Drilling Protocol</Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}
              {isInactive && (
                <View style={st.implantActions}>
                  <View
                    style={st.inactiveHistoryChip}
                    data-testid={`inactive-history-${idx}`}
                  >
                    <Ionicons name="lock-closed" size={12} color={THEME.colors.textMuted} />
                    <Text style={st.inactiveHistoryText}>
                      Historical record — read-only
                    </Text>
                  </View>
                  {/* iter-351: Compare with current revision — teaching aid. */}
                  {hasActiveReplacement && (
                    <TouchableOpacity accessibilityRole="button"
                      style={st.compareChip}
                      onPress={openCompareR0}
                      activeOpacity={0.7}
                      data-testid={`compare-r0-${idx}`}
                      testID={`compare-r0-${idx}`}
                    >
                      <Ionicons name="git-compare" size={12} color={THEME.colors.primaryDark} />
                      <Text style={st.compareChipText}>
                        Compare with current
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}
              {expandedProtocol === idx && !isInactive && plan.bone_type && (
                <View style={st.inlineProtocol}>
                  <View style={st.inlineProtocolHeader}>
                    <Ionicons name="construct" size={16} color={THEME.colors.primary} />
                    <Text style={st.inlineProtocolTitle}>
                      Drilling Sequence: {plan.brand} {plan.diameter}mm (
                      {plan.bone_type})
                    </Text>
                  </View>
                  {generateDrillingProtocol(
                    plan.brand,
                    plan.system,
                    plan.diameter,
                    plan.bone_type,
                    plan.length,
                  ).map((p, idx) =>
                    p.step === 0 ? (
                      <View key={`kit-${idx}`} style={st.kitSeparator}>
                        <Text style={st.kitSeparatorText}>{p.drill}</Text>
                      </View>
                    ) : (
                      <View key={`step-${idx}`} style={st.protocolStepRow}>
                        <View style={st.protocolStepBadge}>
                          <Text style={st.protocolStepBadgeText}>{p.step}</Text>
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={st.protocolDrillText}>{p.drill}</Text>
                          <Text style={st.protocolMetaText}>
                            {p.speed} | {p.depth}
                          </Text>
                        </View>
                      </View>
                    ),
                  )}
                  {/* Print / Export Drilling Protocol PDF — single entry, same popover as elsewhere */}
                  {showDrillingProtocol && (
                    <View style={{ marginTop: 8 }}>
                      <ExportPrintMenu
                        label="Print / Export Drilling Protocol PDF"
                        buttonStyle={{
                          backgroundColor: THEME.colors.textBody,
                          paddingVertical: 10,
                          borderRadius: 8,
                        }}
                        textStyle={{
                          color: THEME.colors.textInverse,
                          fontSize: 12,
                          fontWeight: "700",
                          letterSpacing: 0.3,
                        }}
                        triggerIcon="share-outline"
                        triggerIconSize={14}
                        testID={`drilling-export-print-${idx}`}
                        popoverTitle="Drilling Protocol"
                        printLabel="Print drilling protocol"
                        exportLabel="Export drilling protocol PDF"
                        onPrint={() => {
                          const steps = generateDrillingProtocol(
                            plan.brand,
                            plan.system,
                            plan.diameter,
                            plan.bone_type || "D2",
                            plan.length,
                          );
                          return printDrillingProtocolPdf({
                            implant: plan,
                            bone: plan.bone_type || "D2",
                            tooth: plan.position || "",
                            patientName,
                            patientId,
                            procedureDate,
                            procedureId,
                            steps,
                          });
                        }}
                        onExport={() => {
                          const steps = generateDrillingProtocol(
                            plan.brand,
                            plan.system,
                            plan.diameter,
                            plan.bone_type || "D2",
                            plan.length,
                          );
                          return exportDrillingProtocolPdf({
                            implant: plan,
                            bone: plan.bone_type || "D2",
                            tooth: plan.position || "",
                            patientName,
                            patientId,
                            procedureDate,
                            procedureId,
                            steps,
                          });
                        }}
                      />
                    </View>
                  )}
                </View>
              )}
              {expandedProtocol === idx &&
                !isInactive &&
                !plan.bone_type &&
                showDrillingProtocol && (
                  <View style={st.inlineProtocol}>
                    <Text
                      style={{
                        fontSize: 12,
                        color: THEME.colors.danger,
                        textAlign: "center",
                        padding: 8,
                        fontWeight: "600",
                      }}
                    >
                      Bone type is not set for this implant.
                    </Text>
                    <Text
                      style={{
                        fontSize: 12,
                        color: THEME.colors.textMuted,
                        textAlign: "center",
                        paddingHorizontal: 12,
                        paddingBottom: 8,
                      }}
                    >
                      {term("Drilling Protocol (and its Print / Export PDF) will unlock once the supervising student sets a bone type.")}
                    </Text>
                  </View>
                )}
            </View>

            {/* iter-350: intermediate FAILED replacement tiles (R1 … R(n-1)) —
              all past revisions accumulated in `surv.replacement.chain[]`. */}
            {chainArr.map((c: any, ci: number) => {
              const revNum = c.revision_number || ci + 1;
              const brand =
                c.brand ||
                (c.system || "").split(" — ")[0] ||
                c.system ||
                "System";
              const systemName =
                c.system_name ||
                (c.system || "").split(" — ")[1] ||
                c.system ||
                "";
              const tooth = c.tooth_number || plan.position;
              return (
                <View
                  key={`chain-${idx}-${revNum}`}
                  style={[
                    st.implantCard,
                    st.implantCardInactive,
                    isZygCase && st.zygCenteredCard,
                  ]}
                  data-testid={`implant-revision-${idx}-r${revNum}`}
                >
                  <View style={st.implantCardHeader}>
                    <View
                      style={[st.positionBadge, { backgroundColor: THEME.colors.iconMuted }]}
                    >
                      <Text style={st.positionText}>{tooth}</Text>
                    </View>
                    <ColorStripe
                      brand={brand}
                      system={systemName}
                      diameter={c.diameter}
                      active={false}
                      testID={`implant-revision-stripe-${idx}-r${revNum}`}
                    />
                    <View style={st.implantInfo}>
                      <View
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 6,
                          flexWrap: "wrap",
                        }}
                      >
                        <Text
                          style={[st.implantTitle, st.textMuted]}
                          numberOfLines={2}
                        >
                          {brand}
                          {systemName ? ` - ${systemName}` : ""}
                        </Text>
                        <View style={st.revChip}>
                          <Text style={st.revChipText}>R{revNum}</Text>
                        </View>
                        <View style={[st.statusChip, st.statusChipInactive]}>
                          <Text style={st.statusChipText}>Inactive</Text>
                        </View>
                      </View>
                      <Text style={[st.implantSpecs, st.textMuted]}>
                        D: {c.diameter}mm | L: {c.length}mm
                      </Text>
                      <Text style={st.inactiveNote}>
                        Failed — replaced
                        {c.failure_reason ? ` · ${c.failure_reason}` : ""}
                      </Text>
                    </View>
                  </View>
                  {(c.placement_date ||
                    c.insertion_torque_ncm != null ||
                    c.isq != null ||
                    c.lot_number) && (
                    <View style={st.implantDetails}>
                      {c.insertion_torque_ncm != null && (
                        <View style={st.torqueRow}>
                          <Ionicons
                            name="speedometer"
                            size={14}
                            color={THEME.colors.warning}
                          />
                          <Text style={st.torqueText}>
                            Torque:{" "}
                            <Text style={st.torqueValue}>
                              {c.insertion_torque_ncm} Ncm
                            </Text>
                          </Text>
                        </View>
                      )}
                      {c.isq != null && (
                        <Text style={st.detailText}>ISQ: {c.isq}</Text>
                      )}
                      {c.lot_number && (
                        <Text style={st.detailText}>Lot: {c.lot_number}</Text>
                      )}
                      {c.placement_date && (
                        <Text style={st.detailText}>
                          Placed on: {c.placement_date}
                        </Text>
                      )}
                      {c.failure_date && (
                        <Text style={st.detailText}>
                          Failed on: {String(c.failure_date).slice(0, 10)}
                        </Text>
                      )}
                      {(() => {
                        const a = augSummary(c.augmentation);
                        return a ? (
                          <Text
                            style={st.detailText}
                            data-testid={`implant-revision-aug-${idx}-r${revNum}`}
                          >
                            Augmentation: {a}
                          </Text>
                        ) : null;
                      })()}
                    </View>
                  )}
                  <View style={st.implantActions}>
                    <View style={st.inactiveHistoryChip}>
                      <Ionicons name="lock-closed" size={12} color={THEME.colors.textMuted} />
                      <Text style={st.inactiveHistoryText}>
                        Historical record — read-only
                      </Text>
                    </View>
                    {/* iter-351: Compare chain revision vs current. */}
                    <TouchableOpacity accessibilityRole="button"
                      style={st.compareChip}
                      onPress={() => openCompareChain(c)}
                      activeOpacity={0.7}
                      data-testid={`compare-chain-${idx}-r${revNum}`}
                      testID={`compare-chain-${idx}-r${revNum}`}
                    >
                      <Ionicons name="git-compare" size={12} color={THEME.colors.primaryDark} />
                      <Text style={st.compareChipText}>
                        Compare with current
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              );
            })}

            {/* iter-350: current ACTIVE replacement tile (R(n)) — only when the
              latest revision has not itself been failed/ended. */}
            {hasActiveReplacement &&
              (() => {
                const repl = surv.replacement;
                const revNum = repl.revision_number || chainArr.length + 1;
                const brand =
                  repl.brand ||
                  (repl.system || "").split(" — ")[0] ||
                  repl.system ||
                  "System";
                const systemName =
                  repl.system_name ||
                  (repl.system || "").split(" — ")[1] ||
                  repl.system ||
                  "";
                const tooth = repl.tooth_number || plan.position;
                return (
                  <View
                    key={`active-repl-${idx}`}
                    style={[st.implantCard, isZygCase && st.zygCenteredCard]}
                    data-testid={`implant-revision-active-${idx}`}
                  >
                    <View style={st.implantCardHeader}>
                      <View
                        style={[
                          st.positionBadge,
                          { backgroundColor: THEME.colors.success },
                        ]}
                      >
                        <Text style={st.positionText}>{tooth}</Text>
                      </View>
                      <ColorStripe
                        brand={brand}
                        system={systemName}
                        diameter={repl.diameter}
                        active
                        testID={`implant-revision-active-stripe-${idx}`}
                      />
                      <View style={st.implantInfo}>
                        <View
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 6,
                            flexWrap: "wrap",
                          }}
                        >
                          <Text style={st.implantTitle} numberOfLines={2}>
                            {brand}
                            {systemName ? ` - ${systemName}` : ""}
                          </Text>
                          <View style={st.revChip}>
                            <Text style={st.revChipText}>R{revNum}</Text>
                          </View>
                          <View style={[st.statusChip, st.statusChipActive]}>
                            <Text style={st.statusChipText}>Active</Text>
                          </View>
                        </View>
                        <Text style={st.implantSpecs}>
                          D: {repl.diameter}mm | L: {repl.length}mm
                        </Text>
                        <Text style={st.revisionNote}>
                          Current implant · replaced #{plan.position}
                        </Text>
                      </View>
                    </View>
                    <View style={st.implantDetails}>
                      {repl.insertion_torque_ncm != null && (
                        <View style={st.torqueRow}>
                          <Ionicons
                            name="speedometer"
                            size={14}
                            color={THEME.colors.warning}
                          />
                          <Text style={st.torqueText}>
                            Torque:{" "}
                            <Text style={st.torqueValue}>
                              {repl.insertion_torque_ncm} Ncm
                            </Text>
                          </Text>
                        </View>
                      )}
                      {repl.isq != null && (
                        <Text style={st.detailText}>ISQ: {repl.isq}</Text>
                      )}
                      {repl.procedure_type && (
                        <Text style={st.detailText}>
                          Procedure: {repl.procedure_type}
                          {repl.prosthetic_component
                            ? ` · ${repl.prosthetic_component}`
                            : ""}
                          {repl.healing_abutment_mm != null
                            ? ` (${repl.healing_abutment_mm}mm)`
                            : ""}
                          {repl.immediate_loading_prosthesis
                            ? ` · ${repl.immediate_loading_prosthesis}`
                            : ""}
                        </Text>
                      )}
                      {repl.lot_number && (
                        <Text style={st.detailText}>
                          Lot: {repl.lot_number}
                        </Text>
                      )}
                      {repl.placement_date && (
                        <Text style={st.detailText}>
                          Placed on: {repl.placement_date}
                        </Text>
                      )}
                      {(() => {
                        const a = augSummary(repl.augmentation);
                        return a ? (
                          <Text
                            style={st.detailText}
                            data-testid={`implant-revision-active-aug-${idx}`}
                          >
                            Augmentation: {a}
                          </Text>
                        ) : null;
                      })()}
                    </View>
                    {/* iter-351: Compare current active vs previous revision. */}
                    <View style={st.implantActions}>
                      <TouchableOpacity accessibilityRole="button"
                        style={st.compareChip}
                        onPress={openCompareActive}
                        activeOpacity={0.7}
                        data-testid={`compare-active-${idx}`}
                        testID={`compare-active-${idx}`}
                      >
                        <Ionicons
                          name="git-compare"
                          size={12}
                          color={THEME.colors.primaryDark}
                        />
                        <Text style={st.compareChipText}>
                          Compare with previous
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })()}
          </React.Fragment>
        );
      })}

      {/* iter-350: Revision tiles (chain + current active replacement) are
          now rendered inline within each site's group above. The prior
          separate render block was removed. */}

      {plans.length === 0 && !isZygCase && (
        <View style={st.emptyState}>
          <Ionicons name="medical-outline" size={36} color={THEME.colors.iconMuted} />
          <Text style={st.emptyText}>No implants planned yet</Text>
          <Text style={st.emptySubtext}>
            Add implant positions for this case
          </Text>
        </View>
      )}
      {isZygCase && showConventionalSection && conventionalOnlyPlans.length === 0 && (
        <View style={[st.emptyState, st.zygCenteredCard]}>
          <Ionicons name="medical-outline" size={36} color={THEME.colors.iconMuted} />
          <Text style={st.emptyText}>No conventional implants planned yet</Text>
          <Text style={st.emptySubtext}>Add conventional anterior implants below</Text>
        </View>
      )}

      {canAddImplant &&
        showConventionalSection &&
        Array.isArray(allowedTeethForModal) &&
        allowedTeethForModal.length > 0 &&
        (() => {
          const planned = new Set(conventionalOnlyPlans.map((p) => p.position));
          const pending = allowedTeethForModal.filter((t) => !planned.has(t));
          if (pending.length === 0) return null;
          return (
            <View
              style={[st.pendingWrap, isZygCase && st.zygCenteredCard]}
              data-testid="pending-implant-teeth"
            >
              <View style={st.pendingHeader}>
                <Ionicons
                  name="alert-circle-outline"
                  size={14}
                  color={THEME.colors.warning}
                />
                <Text style={st.pendingHeaderText}>
                  Pending Implant Selection
                </Text>
                <Text style={st.pendingHint}>
                  Tap a tooth to start its implant plan
                </Text>
              </View>
              <View style={st.pendingRow}>
                {pending.sort().map((t) => (
                  <TouchableOpacity accessibilityRole="button"
                    key={`pending-${t}`}
                    style={st.pendingChip}
                    onPress={() => {
                      setEditingIdx(null);
                      setPendingPreset(t);
                      setShowAddModal(true);
                    }}
                    data-testid={`pending-implant-tooth-${t}`}
                    activeOpacity={0.8}
                  >
                    <Ionicons name="add-circle" size={14} color={THEME.colors.warning} />
                    <Text style={st.pendingChipText}>Implant {t}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          );
        })()}

      {canAddImplant && showConventionalSection && (
        <TouchableOpacity accessibilityRole="button"
          style={[st.addButton, isZygCase && st.zygCenteredCard]}
          onPress={() => {
            setEditingIdx(null);
            setPendingPreset(undefined);
            setShowAddModal(true);
          }}
          disabled={saving}
          data-testid="add-implant-btn"
        >
          {saving ? (
            <ActivityIndicator color={THEME.colors.primary} size="small" />
          ) : (
            <>
              <Ionicons name="add-circle" size={20} color={THEME.colors.primary} />
              <Text style={st.addButtonText}>
                {isZygCase ? "Add Conventional Implant" : "Add Implant Position"}
              </Text>
            </>
          )}
        </TouchableOpacity>
      )}

      {/* Add/Edit Modal */}
      <ImplantPlanModal
        visible={showAddModal}
        onClose={() => {
          setShowAddModal(false);
          setEditingIdx(null);
          setPendingPreset(undefined);
        }}
        onSave={handleAddImplant}
        systems={systems}
        toothRecs={toothRecs}
        presetPosition={pendingPreset}
        usedPositions={
          editingIdx !== null
            ? usedPositions.filter((_, i) => i !== editingIdx)
            : usedPositions
        }
        editItem={editingIdx !== null ? plans[editingIdx] : undefined}
        medicalAssessment={medicalAssessment}
        procedureType={procedureType}
        sitePlan={sitePlan}
        procedureId={procedureId}
        allowedTeeth={allowedTeethForModal}
        missingTeeth={allowedTeethForModal}
        edentulousSiteMeasurements={edentulousSiteMeasurements}
        defaultOcclusocervical={defaultOcclusocervical}
        defaultMesiodistal={defaultMesiodistal}
        procedureStatus={procedureStatus}
        showDrillingProtocol={showDrillingProtocol}
      />

      {/* iter-351: Revision Comparison Modal — opened by "Compare with current"
          / "Compare with previous" chips on tiles in the site's revision chain. */}
      <RevisionComparisonModal
        visible={compareState.open}
        onClose={() => setCompareState((c) => ({ ...c, open: false }))}
        historical={compareState.historical}
        active={compareState.active}
        site={compareState.site}
      />

      {/* ── Bridge nudge — fired after a save reveals an implant-supported pontic ── */}
      <Modal
        visible={!!bridgePrompt}
        transparent
        animationType="fade"
        onRequestClose={() => setBridgePrompt(null)}
      >
<ToastHost />
        <View style={st.bridgeBackdrop}>
          <View style={st.bridgeSheet}>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 8,
                marginBottom: 6,
              }}
            >
              <Ionicons name="git-network-outline" size={20} color={THEME.colors.primary} />
              <Text style={st.bridgeTitle}>Three-unit bridge?</Text>
            </View>
            <Text style={st.bridgeBody}>
              {bridgePrompt ? describeBridgeCandidate(bridgePrompt) : ""}
            </Text>
            <Text
              style={[
                st.bridgeBody,
                { marginTop: 8, fontWeight: "700", color: THEME.colors.primaryDark },
              ]}
            >
              Would you like to give a three-unit implant-supported bridge
              prosthesis?
            </Text>
            <View style={{ flexDirection: "row", gap: 10, marginTop: 14 }}>
              <TouchableOpacity accessibilityRole="button"
                style={[st.bridgeBtn, st.bridgeBtnGhost]}
                onPress={() => {
                  // User declined — surface the clinical recommendation as info.
                  const cand = bridgePrompt;
                  setBridgePrompt(null);
                  if (cand) {
                    notify(
                      "Three-unit bridge is indicated",
                      `Clinical recommendation: a 3-unit bridge with ${cand.pontics.join(", ")} as the pontic. You may still choose your own prosthesis when entering Phase 2.`,
                    );
                  }
                }}
                testID="bridge-prompt-no"
              >
                <Text style={st.bridgeBtnGhostText}>No, choose my own</Text>
              </TouchableOpacity>
              <TouchableOpacity accessibilityRole="button"
                style={[st.bridgeBtn, st.bridgeBtnPrimary]}
                onPress={() => {
                  // Yes → ask material before persisting.
                  setBridgeMaterialFor(bridgePrompt);
                  setBridgePrompt(null);
                }}
                testID="bridge-prompt-yes"
              >
                <Text style={st.bridgeBtnPrimaryText}>Yes, set as default</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ── Material picker after Yes ── */}
      <Modal
        visible={!!bridgeMaterialFor}
        transparent
        animationType="slide"
        onRequestClose={() => setBridgeMaterialFor(null)}
      >
<ToastHost />
        <View style={st.bridgeBackdrop}>
          <View style={st.bridgeSheet}>
            <Text style={st.bridgeTitle}>Bridge material</Text>
            <Text style={st.bridgeBody}>
              Pick a starting material — you can refine it during Phase 4
              prosthesis delivery.
            </Text>
            {BRIDGE_MATERIALS.map((mat) => (
              <TouchableOpacity accessibilityRole="button"
                key={mat}
                style={st.bridgeMaterialRow}
                onPress={() => {
                  const cand = bridgeMaterialFor;
                  setBridgeMaterialFor(null);
                  if (cand && onBridgeConfirmed) {
                    onBridgeConfirmed({
                      design: "Three-unit implant-supported bridge",
                      material: mat,
                      pontics: cand.pontics,
                      implants: cand.implants,
                    });
                  }
                  notify(
                    "Saved",
                    `Default prosthesis set to: Three-unit implant-supported bridge (${mat}).`,
                  );
                }}
                testID={`bridge-material-${mat.replace(/\s+/g, "-").toLowerCase()}`}
              >
                <Ionicons name="ellipse-outline" size={18} color={THEME.colors.primary} />
                <Text style={st.bridgeMaterialText}>{mat}</Text>
              </TouchableOpacity>
            ))}
            <TouchableOpacity accessibilityRole="button"
              style={[st.bridgeBtn, st.bridgeBtnGhost, { marginTop: 8 }]}
              onPress={() => setBridgeMaterialFor(null)}
            >
              <Text style={st.bridgeBtnGhostText}>Skip — decide later</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

// ── Add/Edit Implant Modal Component ───────────────────────
function ImplantPlanModal({
  visible,
  onClose,
  onSave,
  systems,
  toothRecs,
  usedPositions,
  editItem,
  medicalAssessment,
  procedureType,
  procedureId,
  allowedTeeth,
  presetPosition,
  edentulousSiteMeasurements,
  defaultOcclusocervical,
  defaultMesiodistal,
  missingTeeth,
  procedureStatus,
  showDrillingProtocol: showDrillingProtocolProp,
  sitePlan,
}: {
  sitePlan?: SitePlan;
  visible: boolean;
  onClose: () => void;
  onSave: (item: ImplantPlanItem) => void;
  systems: ImplantSystem[];
  toothRecs: Record<string, any>;
  usedPositions: string[];
  editItem?: ImplantPlanItem;
  medicalAssessment?: Record<string, string>;
  procedureType?: string;
  procedureId: string;
  allowedTeeth?: string[];
  presetPosition?: string;
  edentulousSiteMeasurements?: Record<string, { oc?: string; md?: string }>;
  defaultOcclusocervical?: string;
  defaultMesiodistal?: string;
  missingTeeth?: string[];
  procedureStatus?: string;
  showDrillingProtocol?: boolean;
}) {
  const [step, setStep] = useState(1);
  const [position, setPosition] = useState("");

  const POST_PHASE1_APPROVED = new Set([
    "phase1_approved",
    "pending_phase2",
    "phase2_approved",
    "pending_stage2_surgical",
    "stage2_surgical_approved",
    "pending_stage2_prosthetic",
    "completed",
  ]);
  const streamlinedEdit =
    !!editItem && POST_PHASE1_APPROVED.has(procedureStatus || "");

  const showDrillingProtocol =
    showDrillingProtocolProp !== undefined
      ? showDrillingProtocolProp
      : !isPhase1Status(procedureStatus);

  // When the modal opens freshly (no editItem) with a presetPosition provided,
  // auto-fill the tooth position so the student skips the picker step.
  useEffect(() => {
    if (!visible) return;
    if (editItem) {
      setPosition(editItem.position || "");
      return;
    }
    if (presetPosition) setPosition(presetPosition);
    else setPosition("");
  }, [visible, presetPosition, editItem]);
  const [mode, setMode] = useState<"choose" | "suggest">("choose");
  const [selectedSystem, setSelectedSystem] = useState<ImplantSystem | null>(
    null,
  );
  const [boneWidth, setBoneWidth] = useState("");
  const [boneHeight, setBoneHeight] = useState("");
  const [boneType, setBoneType] = useState("");
  const [searching, setSearching] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [selectedImplant, setSelectedImplant] = useState<{
    diameter: number;
    length: number;
    brand: string;
    system: string;
  } | null>(null);
  const [riskResult, setRiskResult] = useState<any>(null);
  const [riskLoading, setRiskLoading] = useState(false);
  const [showSystemDD, setShowSystemDD] = useState(false);
  const [systemSearch, setSystemSearch] = useState("");
  const [showAllResults, setShowAllResults] = useState(false);

  // Suggest Me states
  const [sProcedures, setSProcedures] = useState<string[]>([]);
  const PROCEDURES = [
    "Conventional Implant Placement",
    "Conventional Implant Placement with Bone Graft",
    "Immediate Implant Placement",
    "Immediate Implant Placement with Bone Graft",
    "Sinus Lift",
    "Restricted Bone Height",
    "Narrow Ridge",
  ];
  const BONE_TYPES = ["D1", "D2", "D3", "D4"];

  useEffect(() => {
    if (visible) {
      if (editItem) {
        setPosition(editItem.position);
        setBoneWidth(editItem.bone_width?.toString() || "");
        setBoneHeight(editItem.bone_height?.toString() || "");
        setBoneType(editItem.bone_type || "");
        setSelectedImplant({
          diameter: editItem.diameter,
          length: editItem.length,
          brand: editItem.brand,
          system: editItem.system,
        });
        if (editItem.risk_level) {
          setRiskResult({
            risk_level: editItem.risk_level,
            total_score: editItem.risk_score,
          });
        }
        // Pre-select the matching system in the dropdown
        const matchingSystem = systems.find(
          (s) => s.brand === editItem.brand && s.system === editItem.system,
        );
        if (matchingSystem) {
          setSelectedSystem(matchingSystem);
        }
        setMode("choose");
        setStep(2); // Start at system selection so user can change system/dimensions
      } else {
        resetForm();
        // Auto-prefill Bone Width (← mesiodistal space) and Bone Height (← occlusocervical
        // height) from Phase 1 Step 1 edentulous-site measurements for the preset tooth.
        // Cluster-awareness: when this tooth belongs to a multi-tooth cluster (Scenario 2),
        // the cluster's md value is the TOTAL contiguous edentulous span — not the per-implant
        // available bone width — so we skip boneWidth prefill and only carry boneHeight.
        // The student then enters per-implant bone width manually from CBCT.
        const tooth = presetPosition;
        if (tooth) {
          setPosition(tooth);
          const cluster = clusterOfTooth(tooth, missingTeeth || []);
          const isInCluster = cluster.length >= 2;
          const perTooth = (edentulousSiteMeasurements || {})[tooth] || {};
          const oc = perTooth.oc || defaultOcclusocervical || "";
          if (oc) setBoneHeight(String(oc));
          if (!isInCluster) {
            // Singleton tooth (Scenario 1) — md is the per-implant available width.
            const md = perTooth.md || defaultMesiodistal || "";
            if (md) setBoneWidth(String(md));
          }
        }
      }
    }
  }, [visible, editItem]);

  const resetForm = () => {
    setStep(1);
    setPosition("");
    setMode("choose");
    setSelectedSystem(null);
    setBoneWidth("");
    setBoneHeight("");
    setBoneType("");
    setResult(null);
    setSelectedImplant(null);
    setRiskResult(null);
    setSProcedures([]);
  };

  const handleSearch = async () => {
    setSearching(true);
    setResult(null);
    setShowAllResults(false);
    try {
      if (mode === "choose") {
        const res = await api.get("/implant-library/suggest", {
          params: {
            brand: selectedSystem!.brand,
            system: selectedSystem!.system,
            bone_width: parseFloat(boneWidth),
            bone_height: parseFloat(boneHeight),
            tooth: position,
            bone_type: boneType || undefined,
          },
        });
        setResult(res.data);
      } else {
        const res = await api.post("/implant-library/suggest-auto", {
          tooth: position,
          procedures: sProcedures,
          bone_type: boneType,
          bone_width: parseFloat(boneWidth),
          bone_height: parseFloat(boneHeight),
        });
        setResult(res.data);
      }
      setStep(3);
    } catch {
      notify("Error", "Failed to get suggestions.");
    } finally {
      setSearching(false);
    }
  };

  const handleCalcRisk = async () => {
    if (!selectedImplant || !boneType) return;
    setRiskLoading(true);
    try {
      const res = await api.post("/implant-library/calculate-risk", {
        bone_width: parseFloat(boneWidth),
        bone_height: parseFloat(boneHeight),
        implant_diameter: selectedImplant.diameter,
        implant_length: selectedImplant.length,
        bone_type: boneType,
        procedure: sProcedures[0] || "Conventional Implant Placement",
        tooth: position,
        medical_assessment: medicalAssessment || {},
      });
      setRiskResult(res.data);
    } catch {
      notify("Error", "Failed to calculate risk.");
    } finally {
      setRiskLoading(false);
    }
  };

  const handleConfirm = () => {
    if (!selectedImplant || !position) return;
    onSave({
      position,
      brand: selectedImplant.brand,
      system: selectedImplant.system,
      diameter: selectedImplant.diameter,
      length: selectedImplant.length,
      bone_width: parseFloat(boneWidth) || undefined,
      bone_height: parseFloat(boneHeight) || undefined,
      bone_type: boneType || undefined,
      risk_level: riskResult?.risk_level,
      risk_score: riskResult?.total_score,
    });
  };

  const toothInfo = position ? toothRecs[position] : null;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
<ToastHost />
      <ModalContent
        visible={visible}
        onClose={onClose}
        onSave={onSave}
        systems={systems}
        toothRecs={toothRecs}
        usedPositions={usedPositions}
        editItem={editItem}
        step={step}
        setStep={setStep}
        position={position}
        setPosition={setPosition}
        mode={mode}
        setMode={setMode}
        selectedSystem={selectedSystem}
        setSelectedSystem={setSelectedSystem}
        boneWidth={boneWidth}
        setBoneWidth={setBoneWidth}
        boneHeight={boneHeight}
        setBoneHeight={setBoneHeight}
        boneType={boneType}
        setBoneType={setBoneType}
        searching={searching}
        result={result}
        selectedImplant={selectedImplant}
        setSelectedImplant={setSelectedImplant}
        riskResult={riskResult}
        riskLoading={riskLoading}
        showSystemDD={showSystemDD}
        setShowSystemDD={setShowSystemDD}
        systemSearch={systemSearch}
        setSystemSearch={setSystemSearch}
        showAllResults={showAllResults}
        setShowAllResults={setShowAllResults}
        sProcedures={sProcedures}
        setSProcedures={setSProcedures}
        handleSearch={handleSearch}
        handleCalcRisk={handleCalcRisk}
        handleConfirm={handleConfirm}
        toothInfo={toothInfo}
        procedureType={procedureType}
        sitePlan={sitePlan}
        procedureId={procedureId}
        allowedTeeth={allowedTeeth}
        streamlinedEdit={streamlinedEdit}
        procedureStatus={procedureStatus}
        showDrillingProtocol={showDrillingProtocol}
      />
    </Modal>
  );
}

// Separate inner component to use hooks inside Modal
function ModalContent(props: any) {
  const insets = useSafeAreaInsets();
  const {
    onClose,
    editItem,
    step,
    setStep,
    position,
    setPosition,
    mode,
    setMode,
    selectedSystem,
    setSelectedSystem,
    boneWidth,
    setBoneWidth,
    boneHeight,
    setBoneHeight,
    boneType,
    setBoneType,
    searching,
    result,
    selectedImplant,
    setSelectedImplant,
    riskResult,
    riskLoading,
    showSystemDD,
    setShowSystemDD,
    systemSearch,
    setSystemSearch,
    showAllResults,
    setShowAllResults,
    sProcedures,
    setSProcedures,
    handleSearch,
    handleCalcRisk,
    handleConfirm,
    toothInfo,
    systems,
    usedPositions,
    onSave,
    procedureType: caseProcedureType,
    sitePlan,
    procedureId,
    allowedTeeth,
    streamlinedEdit,
    procedureStatus,
  } = props;
  // Dec 2026: per-site effective procedure. A Sinus Lift case site with no
  // lift is checked like a conventional site (sinus clearance warning), and
  // the implant library match uses the site type (e.g. immediate site).
  const siteEntry = (sitePlan as SitePlan | undefined)?.[position];
  const procedureType =
    caseProcedureType === "Sinus Lift" && siteEntry?.sinus_lift === "none"
      ? "Single Conventional Implant"
      : caseProcedureType;
  const siteProcedureNames = libraryProcedureNames(
    siteEntry?.site_type || undefined,
    caseProcedureType || "",
  );
  const showDrillingProtocol =
    props.showDrillingProtocol !== undefined
      ? props.showDrillingProtocol
      : !isPhase1Status(procedureStatus);

  const BONE_TYPES = ["D1", "D2", "D3", "D4"];
  const PROCEDURES = [
    "Conventional Implant Placement",
    "Conventional Implant Placement with Bone Graft",
    "Immediate Implant Placement",
    "Immediate Implant Placement with Bone Graft",
    "Sinus Lift",
    "Restricted Bone Height",
    "Narrow Ridge",
  ];
  const RESTRICTED_HEIGHT_P1 = [
    "BioHorizons|Tapered Short",
    "BioHorizons|Tapered Short Conical RBT",
    "Bredent|Copa Sky",
    "Dentsply Sirona|Ankylos C/X",
  ];
  const isRestrictedHeight =
    !isNaN(parseFloat(boneHeight)) &&
    parseFloat(boneHeight) > 0 &&
    parseFloat(boneHeight) <= 10;

  // Real-time narrow ridge classification based on bone width
  const narrowRidgeClass = (() => {
    const w = parseFloat(boneWidth);
    if (!w || w <= 0) return null;
    if (w >= 6)
      return {
        label: "Adequate Ridge Width",
        icon: "checkmark-circle" as const,
        color: THEME.colors.success,
        bgColor: THEME.colors.successLight,
        borderColor: THEME.colors.successBorder,
        severity: "safe",
      };
    if (w >= 4.5)
      return {
        label: "Mildly Narrow Ridge",
        icon: "information-circle" as const,
        color: THEME.colors.primary,
        bgColor: THEME.colors.primaryLight,
        borderColor: THEME.colors.primaryBorder,
        severity: "info",
      };
    if (w >= 3)
      return {
        label: "Moderately Narrow Ridge",
        icon: "alert-circle" as const,
        color: THEME.colors.warning,
        bgColor: THEME.colors.warningLight,
        borderColor: THEME.colors.warningBorder,
        severity: "warning",
      };
    return {
      label: "Severely Narrow Ridge — Augmentation Required",
      icon: "close-circle" as const,
      color: THEME.colors.dangerDark,
      bgColor: THEME.colors.dangerLight,
      borderColor: THEME.colors.dangerBorder,
      severity: "critical",
    };
  })();
  const [showProtocol, setShowProtocol] = React.useState(false);
  const [bwFocused, setBwFocused] = React.useState(false);
  const [bhFocused, setBhFocused] = React.useState(false);
  const [aiExplanation, setAiExplanation] = React.useState("");
  const [aiExplaining, setAiExplaining] = React.useState(false);

  const boneWidthInfo = React.useMemo(() => {
    if (!position) return "";
    const t = parseInt(position);
    if ([11, 12, 13, 21, 22, 23].includes(t))
      return "Measure distance between labial and palatal bone plate";
    if ([14, 15, 16, 17, 24, 25, 26, 27].includes(t))
      return "Measure distance between buccal and palatal bone plate";
    if ([31, 32, 33, 41, 42, 43].includes(t))
      return "Measure distance between labial and lingual bone plate";
    if ([34, 35, 36, 37, 44, 45, 46, 47].includes(t))
      return "Measure distance between buccal and lingual bone plate";
    return "";
  }, [position]);

  const boneHeightInfo = React.useMemo(() => {
    if (!position) return "";
    const t = parseInt(position);
    if ([14, 15, 16, 17, 24, 25, 26, 27].includes(t))
      return "Measure from crest of the ridge to the floor of maxillary sinus";
    if ([34, 35, 36, 37, 44, 45, 46, 47].includes(t))
      return "Measure from crest of the ridge to inferior alveolar nerve";
    return "";
  }, [position]);

  // Auto-expand drilling protocol when an implant is selected
  React.useEffect(() => {
    if (selectedImplant) setShowProtocol(true);
  }, [selectedImplant]);

  return (
    <View style={[ms.container, { paddingTop: Math.max(insets.top, 20) }]}>
      {/* Header */}
      <View style={ms.header}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close"
          onPress={onClose}
          style={ms.closeBtn}
          data-testid="modal-close-btn"
        >
          <Ionicons name="close" size={28} color={THEME.colors.text} />
        </TouchableOpacity>
        <Text accessibilityRole="header" style={ms.headerTitle}>
          {editItem ? "Edit" : "Add"} Implant Position
        </Text>
        <Text style={ms.stepIndicator}>
          Step {step}/{streamlinedEdit ? 3 : 4}
        </Text>
      </View>

      {/* Single flex container */}
      <View
        style={{
          flex: 1,
          paddingHorizontal: 16,
          paddingBottom: 16,
          paddingTop: step === 1 ? 130 : 16,
        }}
      >
        {/* STEP 1: Tooth Selection */}
        {step === 1 && (
          <View>
            <Text style={ms.stepTitle}>Select Tooth Position</Text>
            <MiniDentalChart
              selected={position}
              disabled={usedPositions}
              allowedTeeth={allowedTeeth}
              onSelect={(t) => setPosition(t)}
            />
            {Array.isArray(allowedTeeth) && allowedTeeth.length > 0 && (
              <Text
                style={{
                  fontSize: 12,
                  color: THEME.colors.textSecondary,
                  textAlign: "center",
                  marginTop: 4,
                  fontStyle: "italic",
                }}
              >
                Only the {allowedTeeth.length}{" "}
                {allowedTeeth.length === 1 ? "tooth" : "teeth"} marked missing
                in Phase 1 Step 1 can be selected.
              </Text>
            )}
            {position && toothInfo && (
              <View style={ms.recBox}>
                <Text style={ms.recTitle}>
                  Tooth {position}: {toothInfo.region}
                </Text>
                <Text style={ms.recText}>
                  Diameter: {toothInfo.diameter[0]}-{toothInfo.diameter[1]}mm |
                  Length: {toothInfo.length[0]}-{toothInfo.length[1]}mm
                </Text>
              </View>
            )}
            <TouchableOpacity accessibilityRole="button"
              style={[ms.nextBtn, !position && ms.btnDisabled]}
              disabled={!position}
              onPress={() => setStep(2)}
              data-testid="step1-next"
            >
              <Text style={ms.nextBtnText}>Next: Select Implant</Text>
              <Ionicons name="arrow-forward" size={20} color={THEME.colors.textInverse} />
            </TouchableOpacity>
          </View>
        )}

        {/* STEPS 2-4: Scrollable */}
        {step > 1 && (
          <ScrollView style={{ flex: 1 }} contentContainerStyle={ms.scroll}>
            {/* STEP 2: Select Mode & System */}
            {step === 2 && (
              <View>
                <Text style={ms.stepTitle}>Select Implant System</Text>
                {/* Mode Tabs */}
                <View style={ms.modeRow}>
                  <TouchableOpacity accessibilityRole="button"
                    style={[ms.modeBtn, mode === "choose" && ms.modeBtnActive]}
                    onPress={() => setMode("choose")}
                  >
                    <Ionicons
                      name="hand-left-outline"
                      size={16}
                      color={mode === "choose" ? THEME.colors.textInverse : THEME.colors.textSecondary}
                    />
                    <Text
                      style={[
                        ms.modeBtnText,
                        mode === "choose" && ms.modeBtnTextActive,
                      ]}
                    >
                      Let Me Choose
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity accessibilityRole="button"
                    style={[ms.modeBtn, mode === "suggest" && ms.modeBtnActive]}
                    onPress={() => setMode("suggest")}
                  >
                    <Ionicons
                      name="bulb-outline"
                      size={16}
                      color={mode === "suggest" ? THEME.colors.textInverse : THEME.colors.textSecondary}
                    />
                    <Text
                      style={[
                        ms.modeBtnText,
                        mode === "suggest" && ms.modeBtnTextActive,
                      ]}
                    >
                      Suggest Me
                    </Text>
                  </TouchableOpacity>
                </View>

                {mode === "choose" ? (
                  <>
                    <TouchableOpacity accessibilityRole="button"
                      style={ms.dropdown}
                      onPress={() => setShowSystemDD(true)}
                      data-testid="modal-system-dropdown"
                    >
                      <Text
                        style={selectedSystem ? ms.ddText : ms.ddPlaceholder}
                      >
                        {selectedSystem
                          ? `${selectedSystem.brand} - ${selectedSystem.system}`
                          : `Select System (${systems.length})`}
                      </Text>
                      <Ionicons name="chevron-down" size={20} color={THEME.colors.textSecondary} />
                    </TouchableOpacity>

                    {/* Show all available options of the selected system */}
                    {selectedSystem && (
                      <View
                        style={ms.systemOptionsBox}
                        data-testid="system-options-list"
                      >
                        <Text style={ms.systemOptionsTitle}>
                          Available Options: {selectedSystem.brand} -{" "}
                          {selectedSystem.system}
                        </Text>
                        {/* ── Verbatim Indications & Features from institutional doc ── */}
                        {(() => {
                          const detail = getImplantDetails(
                            selectedSystem.brand,
                            selectedSystem.system,
                          );
                          if (!detail) {
                            // Fallback to the legacy short indication when the system isn't in the doc yet.
                            return selectedSystem.indication ? (
                              <View
                                style={ms.indicationBanner}
                                data-testid="selected-system-indication"
                              >
                                <Ionicons
                                  name="information-circle"
                                  size={16}
                                  color={THEME.colors.primary}
                                />
                                <Text style={ms.indicationBannerText}>
                                  {selectedSystem.indication}
                                </Text>
                              </View>
                            ) : null;
                          }
                          return (
                            <>
                              {detail.indications ? (
                                <View
                                  style={ms.indicationBanner}
                                  data-testid="phase1-indications-detail"
                                >
                                  <Ionicons
                                    name="checkmark-circle"
                                    size={16}
                                    color={THEME.colors.primary}
                                  />
                                  <View style={{ flex: 1 }}>
                                    <Text
                                      style={[
                                        ms.indicationBannerText,
                                        { fontWeight: "700", marginBottom: 2 },
                                      ]}
                                    >
                                      Indications
                                    </Text>
                                    <Text style={ms.indicationBannerText}>
                                      {detail.indications}
                                    </Text>
                                  </View>
                                </View>
                              ) : null}
                              {detail.features ? (
                                <View
                                  style={ms.indicationBanner}
                                  data-testid="phase1-features-detail"
                                >
                                  <Ionicons
                                    name="sparkles"
                                    size={16}
                                    color={THEME.colors.primary}
                                  />
                                  <View style={{ flex: 1 }}>
                                    <Text
                                      style={[
                                        ms.indicationBannerText,
                                        { fontWeight: "700", marginBottom: 2 },
                                      ]}
                                    >
                                      Features
                                    </Text>
                                    <Text style={ms.indicationBannerText}>
                                      {detail.features}
                                    </Text>
                                  </View>
                                </View>
                              ) : null}
                            </>
                          );
                        })()}
                        <View style={ms.systemOptionsGrid}>
                          <View style={ms.systemOptionsCol}>
                            <Text style={ms.systemOptionsLabel}>
                              Diameters (mm)
                            </Text>
                            <Text style={ms.systemOptionsValues}>
                              {selectedSystem.diameters.join(", ")}
                            </Text>
                          </View>
                          <View style={ms.systemOptionsCol}>
                            <Text style={ms.systemOptionsLabel}>
                              Lengths (mm)
                            </Text>
                            <Text style={ms.systemOptionsValues}>
                              {selectedSystem.lengths.join(", ")}
                            </Text>
                          </View>
                        </View>
                        <Text style={ms.systemOptionsCount}>
                          {selectedSystem.count} size combinations available
                        </Text>
                      </View>
                    )}

                    {/* Drilling Protocol - shown after system is selected in Phase 2+ */}
                    {selectedSystem &&
                      !streamlinedEdit &&
                      showDrillingProtocol && (
                        <View
                          style={ms.protocolBox}
                          data-testid="drilling-protocol"
                        >
                          <View style={ms.protocolHeader}>
                            <Ionicons
                              name="construct"
                              size={18}
                              color={THEME.colors.primary}
                            />
                            <Text style={ms.protocolTitle}>
                              Drilling Protocol: {selectedSystem.brand}{" "}
                              {selectedSystem.system}
                            </Text>
                          </View>
                          <Text style={ms.protocolSubtitle}>
                            Diameters: {selectedSystem.diameters.join(", ")}mm |
                            Lengths: {selectedSystem.lengths.join(", ")}mm
                          </Text>
                          {selectedSystem.diameters.length > 0 && (
                            <>
                              <Text style={ms.protocolDiameterLabel}>
                                Sequence for {selectedSystem.diameters[0]}mm
                                (Bone: {boneType || "D2"})
                              </Text>
                              {generateDrillingProtocol(
                                selectedSystem.brand,
                                selectedSystem.system,
                                selectedSystem.diameters[0],
                                boneType || "D2",
                                selectedSystem.lengths?.[0],
                              ).map((p, idx) =>
                                p.step === 0 ? (
                                  <View
                                    key={`kit-${idx}`}
                                    style={ms.kitSeparator}
                                  >
                                    <Text style={ms.kitSeparatorText}>
                                      {p.drill}
                                    </Text>
                                  </View>
                                ) : (
                                  <View
                                    key={`step-${idx}`}
                                    style={ms.protocolStep}
                                  >
                                    <View style={ms.protocolStepNum}>
                                      <Text style={ms.protocolStepNumText}>
                                        {p.step}
                                      </Text>
                                    </View>
                                    <View style={{ flex: 1 }}>
                                      <Text style={ms.protocolDrill}>
                                        {p.drill}
                                      </Text>
                                      <Text style={ms.protocolDetail}>
                                        {p.speed} | {p.depth}
                                      </Text>
                                      <Text style={ms.protocolNote}>
                                        {p.note}
                                      </Text>
                                    </View>
                                  </View>
                                ),
                              )}
                            </>
                          )}
                        </View>
                      )}

                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 6,
                      }}
                    >
                      <Text style={ms.inputLabel}>Bone Width (mm)</Text>
                      {boneWidthInfo ? (
                        <Ionicons
                          name="information-circle"
                          size={18}
                          color={THEME.colors.primary}
                        />
                      ) : null}
                    </View>
                    {boneWidthInfo && !bwFocused ? (
                      <Text
                        style={{
                          fontSize: 12,
                          color: THEME.colors.primary,
                          marginBottom: 4,
                          marginLeft: 2,
                          fontStyle: "italic",
                        }}
                      >
                        {boneWidthInfo}
                      </Text>
                    ) : null}
                    <TextInput
                      style={ms.input}
                      value={boneWidth}
                      onChangeText={setBoneWidth}
                      keyboardType="decimal-pad"
                      placeholder="e.g. 7"
                      onFocus={() => setBwFocused(true)}
                      onBlur={() => setBwFocused(false)}
                      data-testid="modal-bone-width"
                    />
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 6,
                      }}
                    >
                      <Text style={ms.inputLabel}>Bone Height (mm)</Text>
                      {boneHeightInfo ? (
                        <Ionicons
                          name="information-circle"
                          size={18}
                          color={THEME.colors.primary}
                        />
                      ) : null}
                    </View>
                    {boneHeightInfo && !bhFocused ? (
                      <Text
                        style={{
                          fontSize: 12,
                          color: THEME.colors.primary,
                          marginBottom: 4,
                          marginLeft: 2,
                          fontStyle: "italic",
                        }}
                      >
                        {boneHeightInfo}
                      </Text>
                    ) : null}
                    <TextInput
                      style={ms.input}
                      value={boneHeight}
                      onChangeText={setBoneHeight}
                      keyboardType="decimal-pad"
                      placeholder="e.g. 12"
                      onFocus={() => setBhFocused(true)}
                      onBlur={() => setBhFocused(false)}
                      data-testid="modal-bone-height"
                    />
                    {isRestrictedHeight && (
                      <View
                        style={ms.restrictedBanner}
                        data-testid="choose-restricted-warning"
                      >
                        <Ionicons
                          name="alert-circle"
                          size={16}
                          color={THEME.colors.warning}
                        />
                        <Text style={ms.restrictedBannerText}>
                          Restricted bone height detected. Recommended systems:
                          BioHorizons Tapered Short, Tapered Short Conical RBT,
                          Bredent Copa Sky, Ankylos C/X.
                        </Text>
                      </View>
                    )}
                    {narrowRidgeClass && (
                      <View
                        style={[
                          ms.narrowRidgeBanner,
                          {
                            backgroundColor: narrowRidgeClass.bgColor,
                            borderColor: narrowRidgeClass.borderColor,
                          },
                        ]}
                        data-testid="choose-narrow-ridge-indicator"
                      >
                        <Ionicons
                          name={narrowRidgeClass.icon}
                          size={18}
                          color={narrowRidgeClass.color}
                        />
                        <View style={{ flex: 1 }}>
                          <Text
                            style={[
                              ms.narrowRidgeLabel,
                              { color: narrowRidgeClass.color },
                            ]}
                          >
                            {narrowRidgeClass.label}
                          </Text>
                          <Text style={ms.narrowRidgeSubtext}>
                            Ridge Width = Bone Width ({boneWidth}mm)
                          </Text>
                        </View>
                      </View>
                    )}
                  </>
                ) : (
                  <>
                    <Text style={ms.inputLabel}>Procedure Type</Text>
                    {PROCEDURES.map((proc) => {
                      const sel = sProcedures.includes(proc);
                      return (
                        <TouchableOpacity accessibilityRole="checkbox" accessibilityState={{ checked: !!(sel) }}
                          key={proc}
                          style={[ms.procChip, sel && ms.procChipActive]}
                          onPress={() =>
                            setSProcedures((prev: string[]) =>
                              sel
                                ? prev.filter((p: string) => p !== proc)
                                : [...prev, proc],
                            )
                          }
                        >
                          <Ionicons
                            name={sel ? "checkbox" : "square-outline"}
                            size={18}
                            color={sel ? THEME.colors.primary : THEME.colors.textMuted}
                          />
                          <Text
                            style={[
                              ms.procChipText,
                              sel && ms.procChipTextActive,
                            ]}
                          >
                            {proc}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                    <Text style={ms.inputLabel}>Bone Type</Text>
                    <View style={ms.boneTypeRow}>
                      {BONE_TYPES.map((bt) => (
                        <TouchableOpacity accessibilityRole="button"
                          key={bt}
                          style={[
                            ms.boneTypeBtn,
                            boneType === bt && ms.boneTypeBtnActive,
                          ]}
                          onPress={() => setBoneType(bt)}
                        >
                          <Text
                            style={[
                              ms.boneTypeBtnText,
                              boneType === bt && ms.boneTypeBtnTextActive,
                            ]}
                          >
                            {bt}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 6,
                      }}
                    >
                      <Text style={ms.inputLabel}>Bone Width (mm)</Text>
                      {boneWidthInfo ? (
                        <Ionicons
                          name="information-circle"
                          size={18}
                          color={THEME.colors.primary}
                        />
                      ) : null}
                    </View>
                    {boneWidthInfo && !bwFocused ? (
                      <Text
                        style={{
                          fontSize: 12,
                          color: THEME.colors.primary,
                          marginBottom: 4,
                          marginLeft: 2,
                          fontStyle: "italic",
                        }}
                      >
                        {boneWidthInfo}
                      </Text>
                    ) : null}
                    <TextInput
                      style={ms.input}
                      value={boneWidth}
                      onChangeText={setBoneWidth}
                      keyboardType="decimal-pad"
                      placeholder="e.g. 7"
                      onFocus={() => setBwFocused(true)}
                      onBlur={() => setBwFocused(false)}
                    />
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 6,
                      }}
                    >
                      <Text style={ms.inputLabel}>Bone Height (mm)</Text>
                      {boneHeightInfo ? (
                        <Ionicons
                          name="information-circle"
                          size={18}
                          color={THEME.colors.primary}
                        />
                      ) : null}
                    </View>
                    {boneHeightInfo && !bhFocused ? (
                      <Text
                        style={{
                          fontSize: 12,
                          color: THEME.colors.primary,
                          marginBottom: 4,
                          marginLeft: 2,
                          fontStyle: "italic",
                        }}
                      >
                        {boneHeightInfo}
                      </Text>
                    ) : null}
                    <TextInput
                      style={ms.input}
                      value={boneHeight}
                      onChangeText={setBoneHeight}
                      keyboardType="decimal-pad"
                      placeholder="e.g. 12"
                      onFocus={() => setBhFocused(true)}
                      onBlur={() => setBhFocused(false)}
                    />
                    {narrowRidgeClass && (
                      <View
                        style={[
                          ms.narrowRidgeBanner,
                          {
                            backgroundColor: narrowRidgeClass.bgColor,
                            borderColor: narrowRidgeClass.borderColor,
                          },
                        ]}
                        data-testid="suggest-narrow-ridge-indicator"
                      >
                        <Ionicons
                          name={narrowRidgeClass.icon}
                          size={18}
                          color={narrowRidgeClass.color}
                        />
                        <View style={{ flex: 1 }}>
                          <Text
                            style={[
                              ms.narrowRidgeLabel,
                              { color: narrowRidgeClass.color },
                            ]}
                          >
                            {narrowRidgeClass.label}
                          </Text>
                          <Text style={ms.narrowRidgeSubtext}>
                            Ridge Width = Bone Width ({boneWidth}mm)
                          </Text>
                        </View>
                      </View>
                    )}
                  </>
                )}

                <View style={ms.navRow}>
                  <BackButton onPress={() => setStep(1)} />
                  <TouchableOpacity accessibilityRole="button"
                    style={[
                      ms.nextBtn,
                      ms.nextBtnFlex,
                      (mode === "choose"
                        ? !selectedSystem || !boneWidth || !boneHeight
                        : !sProcedures.length ||
                          !boneType ||
                          !boneWidth ||
                          !boneHeight) && ms.btnDisabled,
                    ]}
                    disabled={
                      mode === "choose"
                        ? !selectedSystem ||
                          !boneWidth ||
                          !boneHeight ||
                          searching
                        : !sProcedures.length ||
                          !boneType ||
                          !boneWidth ||
                          !boneHeight ||
                          searching
                    }
                    onPress={handleSearch}
                    data-testid="step2-search"
                  >
                    {searching ? (
                      <ActivityIndicator color={THEME.colors.textInverse} size="small" />
                    ) : (
                      <>
                        <Text style={ms.nextBtnText}>Find Implant</Text>
                        <Ionicons name="search" size={20} color={THEME.colors.textInverse} />
                      </>
                    )}
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {/* STEP 3: Select from Results */}
            {step === 3 && result && (
              <View>
                <Text style={ms.stepTitle}>Select Implant</Text>

                {/* ── High Constraint Mode (Narrow Ridge + Restricted Height) ── */}
                {result.high_constraint_evaluation?.active && (
                  <View
                    style={[
                      ms.highConstraintCard,
                      {
                        borderColor:
                          result.high_constraint_evaluation.risk_level ===
                          "HIGH"
                            ? THEME.colors.dangerBorder
                            : THEME.colors.warningBorder,
                      },
                    ]}
                    data-testid="high-constraint-display"
                  >
                    <View
                      style={[
                        ms.highConstraintBadge,
                        {
                          backgroundColor:
                            result.high_constraint_evaluation.risk_level ===
                            "HIGH"
                              ? THEME.colors.dangerDark
                              : THEME.colors.warning,
                        },
                      ]}
                    >
                      <Ionicons name="warning" size={14} color={THEME.colors.textInverse} />
                      <Text style={ms.highConstraintBadgeText}>
                        High Constraint Mode —{" "}
                        {result.high_constraint_evaluation.risk_level} Risk
                      </Text>
                    </View>
                    <View style={ms.highConstraintRegion}>
                      <Ionicons name="locate" size={16} color={THEME.colors.textBody} />
                      <Text style={ms.highConstraintRegionText}>
                        {result.high_constraint_evaluation.region
                          ?.replace(/_/g, " ")
                          .replace(/\b\w/g, (l: string) => l.toUpperCase())}
                        {result.high_constraint_evaluation.anatomical_constraint
                          ? ` (${result.high_constraint_evaluation.anatomical_constraint.replace(/_/g, " ")})`
                          : ""}
                      </Text>
                    </View>
                    <View style={ms.highConstraintOptions}>
                      <View style={ms.highConstraintOption}>
                        <Text style={ms.highConstraintOptionLabel}>
                          Primary:
                        </Text>
                        <Text style={ms.highConstraintOptionValue}>
                          {result.high_constraint_evaluation.primary_option}
                        </Text>
                      </View>
                      <View style={ms.highConstraintOption}>
                        <Text style={ms.highConstraintOptionLabel}>
                          Alternative:
                        </Text>
                        <Text style={ms.highConstraintOptionValue}>
                          {result.high_constraint_evaluation.secondary_option}
                        </Text>
                      </View>
                    </View>
                    {result.high_constraint_evaluation.recommendations?.map(
                      (r: string, i: number) => (
                        <View key={i} style={ms.highConstraintRecItem}>
                          <View style={ms.highConstraintRecDot} />
                          <Text style={ms.highConstraintRecText}>{r}</Text>
                        </View>
                      ),
                    )}
                    {result.high_constraint_evaluation.warnings?.map(
                      (w: string, i: number) => (
                        <View
                          key={i}
                          style={[
                            ms.highConstraintWarnRow,
                            {
                              borderLeftColor:
                                result.high_constraint_evaluation.risk_level ===
                                "HIGH"
                                  ? THEME.colors.dangerDark
                                  : THEME.colors.warning,
                            },
                          ]}
                        >
                          <Ionicons
                            name="alert-circle"
                            size={14}
                            color={
                              result.high_constraint_evaluation.risk_level ===
                              "HIGH"
                                ? THEME.colors.dangerDark
                                : THEME.colors.warning
                            }
                          />
                          <Text style={ms.highConstraintWarnText}>{w}</Text>
                        </View>
                      ),
                    )}
                  </View>
                )}

                {/* ── Treatment Protocol Display (shown when narrow ridge detected) ── */}
                {result.narrow_ridge_evaluation &&
                  result.narrow_ridge_evaluation.classification !==
                    "adequate" && (
                    <View
                      style={[
                        ms.treatmentProtocolCard,
                        {
                          borderColor:
                            result.narrow_ridge_evaluation.severity ===
                            "critical"
                              ? THEME.colors.dangerBorder
                              : result.narrow_ridge_evaluation.severity ===
                                  "warning"
                                ? THEME.colors.warningBorder
                                : THEME.colors.primaryBorder,
                        },
                      ]}
                      data-testid="treatment-protocol-display"
                    >
                      <View style={ms.treatmentProtocolHeader}>
                        <View
                          style={[
                            ms.treatmentProtocolBadge,
                            {
                              backgroundColor:
                                result.narrow_ridge_evaluation.severity ===
                                "critical"
                                  ? THEME.colors.dangerDark
                                  : result.narrow_ridge_evaluation.severity ===
                                      "warning"
                                    ? THEME.colors.warning
                                    : THEME.colors.primary,
                            },
                          ]}
                        >
                          <Ionicons name="medical" size={14} color={THEME.colors.textInverse} />
                          <Text style={ms.treatmentProtocolBadgeText}>
                            Narrow Ridge Assessment
                          </Text>
                        </View>
                      </View>

                      {/* Classification */}
                      <View
                        style={[
                          ms.treatmentClassRow,
                          {
                            backgroundColor:
                              result.narrow_ridge_evaluation.severity ===
                              "critical"
                                ? THEME.colors.dangerLight
                                : result.narrow_ridge_evaluation.severity ===
                                    "warning"
                                  ? THEME.colors.warningLight
                                  : THEME.colors.primaryLight,
                          },
                        ]}
                      >
                        <Ionicons
                          name={
                            result.narrow_ridge_evaluation.severity ===
                            "critical"
                              ? "close-circle"
                              : result.narrow_ridge_evaluation.severity ===
                                  "warning"
                                ? "alert-circle"
                                : "information-circle"
                          }
                          size={20}
                          color={
                            result.narrow_ridge_evaluation.severity ===
                            "critical"
                              ? THEME.colors.dangerDark
                              : result.narrow_ridge_evaluation.severity ===
                                  "warning"
                                ? THEME.colors.warning
                                : THEME.colors.primary
                          }
                        />
                        <View style={{ flex: 1 }}>
                          <Text
                            style={[
                              ms.treatmentClassLabel,
                              {
                                color:
                                  result.narrow_ridge_evaluation.severity ===
                                  "critical"
                                    ? THEME.colors.dangerDark
                                    : result.narrow_ridge_evaluation
                                          .severity === "warning"
                                      ? THEME.colors.warning
                                      : THEME.colors.primary,
                              },
                            ]}
                          >
                            {
                              result.narrow_ridge_evaluation
                                .classification_label
                            }
                          </Text>
                          <Text style={ms.treatmentClassSub}>
                            Ridge Width:{" "}
                            {result.narrow_ridge_evaluation.ridge_width_mm}mm
                          </Text>
                        </View>
                      </View>

                      {/* Recommended Implant Type */}
                      {result.narrow_ridge_evaluation.recommendation
                        ?.implant_type && (
                        <View style={ms.treatmentRow}>
                          <Ionicons name="fitness" size={16} color={THEME.colors.textBody} />
                          <Text style={ms.treatmentRowLabel}>
                            Implant Type:{" "}
                          </Text>
                          <Text style={ms.treatmentRowValue}>
                            {String(
                              result.narrow_ridge_evaluation.recommendation
                                .implant_type,
                            )
                              .replace(/_/g, " ")
                              .replace(/\b\w/g, (l: string) => l.toUpperCase())}
                          </Text>
                        </View>
                      )}

                      {/* Treatment Protocols */}
                      {result.narrow_ridge_evaluation.recommendation?.protocols
                        ?.length > 0 && (
                        <View style={ms.treatmentSection}>
                          <Text style={ms.treatmentSectionTitle}>
                            Treatment Protocols
                          </Text>
                          {result.narrow_ridge_evaluation.recommendation.protocols.map(
                            (p: string, i: number) => (
                              <View key={i} style={ms.treatmentProtocolItem}>
                                <View style={ms.treatmentProtocolDot} />
                                <Text style={ms.treatmentProtocolItemText}>
                                  {p
                                    .replace(/_/g, " ")
                                    .replace(/\b\w/g, (l: string) =>
                                      l.toUpperCase(),
                                    )}
                                </Text>
                              </View>
                            ),
                          )}
                        </View>
                      )}

                      {/* Bone Density Drilling Protocol */}
                      {showDrillingProtocol &&
                        result.narrow_ridge_evaluation.recommendation
                          ?.drilling_protocol_label && (
                          <View style={ms.treatmentRow}>
                            <Ionicons
                              name="construct"
                              size={16}
                              color={THEME.colors.textBody}
                            />
                            <Text style={ms.treatmentRowLabel}>Drilling: </Text>
                            <Text style={ms.treatmentRowValue}>
                              {
                                result.narrow_ridge_evaluation.recommendation
                                  .drilling_protocol_label
                              }
                            </Text>
                          </View>
                        )}

                      {/* Clinical Recommendation */}
                      {result.narrow_ridge_evaluation.recommendation?.label && (
                        <View style={ms.treatmentRecommendBox}>
                          <Ionicons name="bulb" size={16} color={THEME.colors.primary} />
                          <Text style={ms.treatmentRecommendText}>
                            {
                              result.narrow_ridge_evaluation.recommendation
                                .label
                            }
                          </Text>
                        </View>
                      )}

                      {/* Warnings */}
                      {result.narrow_ridge_evaluation.warnings?.length > 0 && (
                        <View style={ms.treatmentWarnings}>
                          {result.narrow_ridge_evaluation.warnings.map(
                            (w: any, i: number) => (
                              <View
                                key={i}
                                style={[
                                  ms.treatmentWarningRow,
                                  {
                                    borderLeftColor:
                                      w.severity === "critical"
                                        ? THEME.colors.dangerDark
                                        : w.severity === "high"
                                          ? THEME.colors.warning
                                          : THEME.colors.warningBorder,
                                  },
                                ]}
                              >
                                <Ionicons
                                  name={
                                    w.severity === "critical"
                                      ? "close-circle"
                                      : "alert-circle"
                                  }
                                  size={14}
                                  color={
                                    w.severity === "critical"
                                      ? THEME.colors.dangerDark
                                      : w.severity === "high"
                                        ? THEME.colors.warning
                                        : THEME.colors.warning
                                  }
                                />
                                <Text style={ms.treatmentWarningText}>
                                  {w.message}
                                </Text>
                              </View>
                            ),
                          )}
                        </View>
                      )}
                    </View>
                  )}

                {/* No narrow options warning (Let Me Choose only) */}
                {mode === "choose" && result.narrow_ridge_warning && (
                  <View
                    style={ms.narrowNoOptionsWarning}
                    data-testid="no-narrow-options-warning"
                  >
                    <Ionicons name="warning" size={18} color={THEME.colors.warning} />
                    <Text style={ms.narrowNoOptionsText}>
                      {result.narrow_ridge_warning}
                    </Text>
                  </View>
                )}

                {/* ── BLOCKED: Severe narrow ridge (both modes) ── */}
                {result.narrow_ridge_blocked ||
                result.narrow_ridge_evaluation?.blocked ? (
                  <View>
                    <View
                      style={ms.blockedCard}
                      data-testid="narrow-ridge-blocked"
                    >
                      <Ionicons name="ban" size={40} color={THEME.colors.dangerDark} />
                      <Text style={ms.blockedTitle}>
                        Implant Placement Blocked
                      </Text>
                      <Text style={ms.blockedText}>
                        Ridge width (
                        {result.narrow_ridge_evaluation?.ridge_width_mm}mm) is
                        insufficient for any implant. Bone augmentation (GBR or
                        block graft) is required before implant placement.
                      </Text>
                    </View>
                    <View style={ms.navRow}>
                      <BackButton onPress={() => setStep(2)} />
                    </View>
                  </View>
                ) : (
                  <>
                    {(() => {
                      // Determine implant list based on mode and narrow ridge state
                      let implants: any[];
                      const hasNarrowRidge =
                        result.narrow_ridge_evaluation &&
                        result.narrow_ridge_evaluation.classification !==
                          "adequate";
                      if (mode === "choose") {
                        // iter-385: full system catalogue ranked by closeness to the
                        // entered bone dimensions (ideal Ø = width−3mm, L = height−2mm).
                        const catalogue = result.all_options?.length
                          ? result.all_options
                          : result.recommended?.length
                            ? result.recommended
                            : result.narrow_options || [];
                        implants = rankImplantsByCloseness(
                          catalogue,
                          parseFloat(boneWidth) || null,
                          parseFloat(boneHeight) || null,
                        );
                      } else {
                        implants = (result.recommended_systems || []).flatMap(
                          (s: any) =>
                            (s.implants || []).map((imp: any) => ({
                              ...imp,
                              brand: s.brand,
                              system: s.system,
                              indication: s.indication,
                              procedure_match: s.procedure_match,
                              priority: s.priority,
                              priority_label: s.priority_label,
                            })),
                        );
                      }
                      if (implants.length === 0)
                        return (
                          <Text style={ms.noResults}>
                            No implants found for these measurements.
                          </Text>
                        );
                      const isRestrictedResult =
                        result.restricted_bone_height === true;
                      const isNarrowResult =
                        hasNarrowRidge && mode === "choose";
                      // Safety-aware sort: rank length-blocks last, then by largest width margin first.
                      // Mirrors the Home tab "Let Me Choose" surface so Top 5 always surfaces the safest sizes.
                      const _safetyRank = (imp: any): number => {
                        const v = evaluateImplantSafety({
                          toothPosition: position,
                          boneWidthMm: parseFloat(boneWidth) || null,
                          boneHeightMm: parseFloat(boneHeight) || null,
                          implantDiameterMm: imp.diameter,
                          implantLengthMm: imp.length,
                          procedureType,
                        });
                        if (v.kind === "length_warning") return -Infinity;
                        if (v.kind === "width_warning") return v.marginMm;
                        return Infinity;
                      };
                      const sortedImplants =
                        mode === "choose"
                          ? implants
                          : [...implants].sort(
                              (a, b) => _safetyRank(b) - _safetyRank(a),
                            );
                      const topMatches = sortedImplants.slice(0, 5);
                      const remaining = sortedImplants.slice(5);
                      const displayed = showAllResults
                        ? sortedImplants
                        : topMatches;

                      return (
                        <>
                          {isRestrictedResult && (
                            <View
                              style={ms.restrictedBanner}
                              data-testid="restricted-height-banner"
                            >
                              <Ionicons
                                name="alert-circle"
                                size={18}
                                color={THEME.colors.warning}
                              />
                              <Text style={ms.restrictedBannerText}>
                                Restricted Bone Height (
                                {result.clinical_guidance?.bone_height}mm):
                                Showing priority-based recommendations.
                              </Text>
                            </View>
                          )}
                          {result.restricted_height_warning && (
                            <View
                              style={ms.cautionBanner}
                              data-testid="restricted-d3d4-warning"
                            >
                              <Ionicons
                                name="warning"
                                size={18}
                                color={THEME.colors.dangerDark}
                              />
                              <Text style={ms.cautionBannerText}>
                                {result.restricted_height_warning}
                              </Text>
                            </View>
                          )}
                          <Text style={ms.matchHeader}>
                            {isRestrictedResult
                              ? `Priority-Based Recommendations (${implants.length})`
                              : mode === "choose"
                                ? showAllResults
                                  ? `All Sizes (${sortedImplants.length})`
                                  : `Closest Matches (${Math.min(5, sortedImplants.length)} of ${sortedImplants.length})`
                                : `Top ${Math.min(5, sortedImplants.length)} Best Matches`}
                          </Text>
                          {mode === "choose" && !isRestrictedResult && (
                            <Text
                              style={{
                                fontSize: 12,
                                color: THEME.colors.textMuted,
                                marginBottom: 8,
                              }}
                              data-testid="case-closeness-ranking-hint"
                            >
                              Ranked by closeness to your bone width &amp;
                              height
                              {isNarrowResult
                                ? " · narrow ridge detected — narrow diameters rank first"
                                : ""}
                            </Text>
                          )}
                          {displayed.map((imp: any, i: number) => {
                            const isSelected =
                              selectedImplant?.diameter === imp.diameter &&
                              selectedImplant?.length === imp.length &&
                              selectedImplant?.brand === imp.brand;
                            const verdict = evaluateImplantSafety({
                              toothPosition: position,
                              boneWidthMm: parseFloat(boneWidth) || null,
                              boneHeightMm: parseFloat(boneHeight) || null,
                              implantDiameterMm: imp.diameter,
                              implantLengthMm: imp.length,
                              procedureType,
                            });
                            const blocked = verdict.kind === "length_warning";
                            const warning = verdict.kind === "width_warning";
                            const chip = shortSafetyChip(verdict);
                            const handleTap = () => {
                              if (isSelected) {
                                setSelectedImplant(null);
                                return;
                              }
                              const apply = () => {
                                setSelectedImplant({
                                  diameter: imp.diameter,
                                  length: imp.length,
                                  brand:
                                    imp.brand || selectedSystem?.brand || "",
                                  system:
                                    imp.system || selectedSystem?.system || "",
                                });
                                setShowProtocol(false);
                              };
                              if (blocked) {
                                // iter-340: soft confirmation instead of hard block for posterior length.
                                Alert.alert(
                                  "Bone height conflict",
                                  `${verdict.message}\n\nDo you choose to proceed?`,
                                  [
                                    { text: "Exit", style: "cancel" },
                                    {
                                      text: "Continue",
                                      onPress: async () => {
                                        apply();
                                        try {
                                          await api.post(
                                            "/audit/safety-override",
                                            {
                                              context: "phase1_step2_length",
                                              tooth_position: position,
                                              bone_width:
                                                parseFloat(boneWidth) || null,
                                              bone_height:
                                                parseFloat(boneHeight) || null,
                                              implant_diameter: imp.diameter,
                                              implant_length: imp.length,
                                              short_by:
                                                (verdict as any)
                                                  .actualShortBy ?? null,
                                              verdict_kind: verdict.kind,
                                              system: `${imp.brand || ""} - ${imp.system || ""}`,
                                            },
                                          );
                                        } catch {
                                          /* non-fatal */
                                        }
                                      },
                                    },
                                  ],
                                );
                                return;
                              }
                              if (warning) {
                                Alert.alert(
                                  "Bone margin warning",
                                  verdict.message,
                                  [
                                    {
                                      text: "Change the selection",
                                      style: "cancel",
                                    },
                                    {
                                      text: "Continue with selection",
                                      onPress: async () => {
                                        apply();
                                        try {
                                          await api.post(
                                            "/audit/safety-override",
                                            {
                                              context: "phase1_step2",
                                              tooth_position: position,
                                              bone_width:
                                                parseFloat(boneWidth) || null,
                                              bone_height:
                                                parseFloat(boneHeight) || null,
                                              implant_diameter: imp.diameter,
                                              implant_length: imp.length,
                                              margin_mm: (verdict as any)
                                                .marginMm,
                                              system: `${imp.brand || selectedSystem?.brand || ""} - ${imp.system || selectedSystem?.system || ""}`,
                                            },
                                          );
                                        } catch {
                                          /* non-fatal */
                                        }
                                      },
                                    },
                                  ],
                                );
                                return;
                              }
                              apply();
                            };
                            return (
                              <TouchableOpacity accessibilityRole="radio" accessibilityState={{ checked: !!(isSelected) }}
                                key={i}
                                style={[
                                  ms.implantOption,
                                  isSelected && ms.implantOptionSelected,
                                  blocked && { opacity: 0.55 },
                                ]}
                                onPress={handleTap}
                                data-testid={`result-implant-${i}`}
                              >
                                <Ionicons
                                  name={
                                    isSelected
                                      ? "radio-button-on"
                                      : "radio-button-off"
                                  }
                                  size={22}
                                  color={isSelected ? THEME.colors.primary : THEME.colors.iconMuted}
                                />
                                <View style={{ flex: 1 }}>
                                  <View
                                    style={{
                                      flexDirection: "row",
                                      alignItems: "center",
                                      flexWrap: "wrap",
                                      gap: 6,
                                    }}
                                  >
                                    <Text style={ms.implantName}>
                                      {imp.brand || selectedSystem?.brand} -{" "}
                                      {imp.system || selectedSystem?.system}
                                    </Text>
                                    {imp.procedure_match && (
                                      <View style={ms.matchBadge}>
                                        <Text style={ms.matchBadgeText}>
                                          Indicated
                                        </Text>
                                      </View>
                                    )}
                                  </View>
                                  <Text style={ms.implantSpec}>
                                    D: {imp.diameter}mm | L: {imp.length}mm
                                  </Text>
                                  {imp.indication ? (
                                    <Text style={ms.ddItemIndication}>
                                      {imp.indication}
                                    </Text>
                                  ) : null}
                                  {chip && (
                                    <View
                                      style={[
                                        ms.safetyChip,
                                        blocked
                                          ? ms.safetyChipBlocked
                                          : ms.safetyChipWarn,
                                      ]}
                                    >
                                      <Ionicons
                                        name={
                                          blocked ? "close-circle" : "warning"
                                        }
                                        size={12}
                                        color={blocked ? THEME.colors.dangerDark : THEME.colors.warning}
                                      />
                                      <Text
                                        style={[
                                          ms.safetyChipText,
                                          {
                                            color: blocked
                                              ? THEME.colors.dangerDark
                                              : THEME.colors.warning,
                                          },
                                        ]}
                                      >
                                        {chip}
                                      </Text>
                                    </View>
                                  )}
                                </View>
                                {imp.priority === 1 && (
                                  <View
                                    style={[
                                      ms.bestBadge,
                                      { backgroundColor: THEME.colors.successLight },
                                    ]}
                                  >
                                    <Text
                                      style={[
                                        ms.bestBadgeText,
                                        { color: THEME.colors.success },
                                      ]}
                                    >
                                      P1
                                    </Text>
                                  </View>
                                )}
                                {imp.priority === 2 && (
                                  <View
                                    style={[
                                      ms.bestBadge,
                                      { backgroundColor: THEME.colors.warningLight },
                                    ]}
                                  >
                                    <Text
                                      style={[
                                        ms.bestBadgeText,
                                        { color: THEME.colors.warning },
                                      ]}
                                    >
                                      P2
                                    </Text>
                                  </View>
                                )}
                                {!imp.priority && i === 0 && (
                                  <View style={ms.bestBadge}>
                                    <Text style={ms.bestBadgeText}>
                                      Best match
                                    </Text>
                                  </View>
                                )}
                                {!imp.priority &&
                                  i === 1 &&
                                  !blocked &&
                                  !warning && (
                                    <View
                                      style={[
                                        ms.bestBadge,
                                        { backgroundColor: THEME.colors.primaryLight },
                                      ]}
                                    >
                                      <Text
                                        style={[
                                          ms.bestBadgeText,
                                          { color: THEME.colors.primary },
                                        ]}
                                      >
                                        2nd
                                      </Text>
                                    </View>
                                  )}
                                {!imp.priority &&
                                  i === 2 &&
                                  !blocked &&
                                  !warning && (
                                    <View
                                      style={[
                                        ms.bestBadge,
                                        { backgroundColor: THEME.colors.warningLight },
                                      ]}
                                    >
                                      <Text
                                        style={[
                                          ms.bestBadgeText,
                                          { color: THEME.colors.warning },
                                        ]}
                                      >
                                        3rd
                                      </Text>
                                    </View>
                                  )}
                              </TouchableOpacity>
                            );
                          })}
                          {remaining.length > 0 && !showAllResults && (
                            <TouchableOpacity accessibilityRole="button"
                              style={ms.showMoreBtn}
                              onPress={() => setShowAllResults(true)}
                              data-testid="show-more-implants"
                            >
                              <Ionicons
                                name="chevron-down-circle-outline"
                                size={20}
                                color={THEME.colors.primary}
                              />
                              <Text style={ms.showMoreText}>
                                Show {remaining.length} more option
                                {remaining.length > 1 ? "s" : ""}
                              </Text>
                            </TouchableOpacity>
                          )}
                          {showAllResults && remaining.length > 0 && (
                            <TouchableOpacity accessibilityRole="button"
                              style={ms.showMoreBtn}
                              onPress={() => setShowAllResults(false)}
                            >
                              <Ionicons
                                name="chevron-up-circle-outline"
                                size={20}
                                color={THEME.colors.primary}
                              />
                              <Text style={ms.showMoreText}>Show less</Text>
                            </TouchableOpacity>
                          )}
                        </>
                      );
                    })()}

                    {/* Drilling Protocol Preview (when implant selected). */}
                    {selectedImplant &&
                      !streamlinedEdit &&
                      showDrillingProtocol && (
                        <View
                          style={ms.protocolPreviewCard}
                          data-testid="drilling-protocol-preview"
                        >
                          <TouchableOpacity accessibilityRole="button"
                            style={ms.protocolPreviewHeader}
                            onPress={() => setShowProtocol(!showProtocol)}
                            data-testid="toggle-drilling-protocol"
                          >
                            <View
                              style={{
                                flexDirection: "row",
                                alignItems: "center",
                                gap: 8,
                              }}
                            >
                              <Ionicons
                                name="construct"
                                size={20}
                                color={THEME.colors.primary}
                              />
                              <Text style={ms.protocolPreviewTitle}>
                                Drilling Protocol
                              </Text>
                            </View>
                            <View
                              style={{
                                flexDirection: "row",
                                alignItems: "center",
                                gap: 4,
                              }}
                            >
                              <Text style={ms.protocolPreviewSub}>
                                {selectedImplant.brand} {selectedImplant.system}{" "}
                                — {selectedImplant.diameter}x
                                {selectedImplant.length}mm
                              </Text>
                              <Ionicons
                                name={
                                  showProtocol ? "chevron-up" : "chevron-down"
                                }
                                size={20}
                                color={THEME.colors.primary}
                              />
                            </View>
                          </TouchableOpacity>
                          {showProtocol && (
                            <View style={ms.protocolPreviewBody}>
                              <Text style={ms.protocolPreviewBone}>
                                Bone Type: {boneType || "D2"} (
                                {boneType === "D1" || boneType === "D2"
                                  ? "Dense"
                                  : "Soft"}{" "}
                                bone)
                              </Text>
                              {generateDrillingProtocol(
                                selectedImplant.brand,
                                selectedImplant.system,
                                selectedImplant.diameter,
                                boneType || "D2",
                                selectedImplant.length,
                              ).map((p, idx) =>
                                p.step === 0 ? (
                                  <View
                                    key={`kit-${idx}`}
                                    style={ms.kitSeparator}
                                  >
                                    <Text style={ms.kitSeparatorText}>
                                      {p.drill}
                                    </Text>
                                  </View>
                                ) : (
                                  <View
                                    key={`step-${idx}`}
                                    style={ms.protocolStep}
                                  >
                                    <View style={ms.protocolStepNum}>
                                      <Text style={ms.protocolStepNumText}>
                                        {p.step}
                                      </Text>
                                    </View>
                                    <View style={{ flex: 1 }}>
                                      <Text style={ms.protocolDrill}>
                                        {p.drill}
                                      </Text>
                                      <Text style={ms.protocolDetail}>
                                        {p.speed} | Depth: {p.depth}mm
                                      </Text>
                                      {p.note ? (
                                        <Text style={ms.protocolNote}>
                                          {p.note}
                                        </Text>
                                      ) : null}
                                    </View>
                                  </View>
                                ),
                              )}
                            </View>
                          )}
                        </View>
                      )}

                    <View style={ms.navRow}>
                      <BackButton onPress={() => setStep(2)} />
                      <TouchableOpacity accessibilityRole="button"
                        style={[
                          streamlinedEdit ? ms.confirmBtn : ms.nextBtn,
                          ms.nextBtnFlex,
                          !selectedImplant && ms.btnDisabled,
                        ]}
                        disabled={!selectedImplant}
                        onPress={() =>
                          streamlinedEdit ? handleConfirm() : setStep(4)
                        }
                        data-testid="step3-next"
                      >
                        <Text
                          style={
                            streamlinedEdit ? ms.confirmBtnText : ms.nextBtnText
                          }
                        >
                          {streamlinedEdit
                            ? "Update Implant"
                            : "Next: Risk Assessment"}
                        </Text>
                        <Ionicons
                          name={
                            streamlinedEdit
                              ? "checkmark-circle"
                              : "arrow-forward"
                          }
                          size={20}
                          color={THEME.colors.textInverse}
                        />
                      </TouchableOpacity>
                    </View>
                  </>
                )}
              </View>
            )}

            {/* STEP 4: Risk Assessment & Confirm */}
            {step === 4 && selectedImplant && (
              <View>
                <Text style={ms.stepTitle}>Risk Assessment & Confirm</Text>
                <View style={ms.summaryCard}>
                  <Text style={ms.summaryLabel}>Tooth Position</Text>
                  <Text style={ms.summaryValue}>
                    {position} {toothInfo ? `(${toothInfo.region})` : ""}
                  </Text>
                  <Text style={ms.summaryLabel}>Implant System</Text>
                  <Text style={ms.summaryValue}>
                    {selectedImplant.brand} - {selectedImplant.system}
                  </Text>
                  <Text style={ms.summaryLabel}>Dimensions</Text>
                  <Text style={ms.summaryValue}>
                    D: {selectedImplant.diameter}mm | L:{" "}
                    {selectedImplant.length}mm
                  </Text>
                  {boneWidth && (
                    <>
                      <Text style={ms.summaryLabel}>Bone</Text>
                      <Text style={ms.summaryValue}>
                        {boneWidth}mm W x {boneHeight}mm H
                      </Text>
                    </>
                  )}
                </View>

                {!riskResult && (
                  <>
                    {!boneType && (
                      <>
                        <Text style={ms.inputLabel}>
                          Bone Type (for risk calculation)
                        </Text>
                        <View style={ms.boneTypeRow}>
                          {BONE_TYPES.map((bt) => (
                            <TouchableOpacity accessibilityRole="button"
                              key={bt}
                              style={[
                                ms.boneTypeBtn,
                                boneType === bt && ms.boneTypeBtnActive,
                              ]}
                              onPress={() => setBoneType(bt)}
                            >
                              <Text
                                style={[
                                  ms.boneTypeBtnText,
                                  boneType === bt && ms.boneTypeBtnTextActive,
                                ]}
                              >
                                {bt}
                              </Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      </>
                    )}
                    <TouchableOpacity accessibilityRole="button"
                      style={[ms.riskBtn, !boneType && ms.btnDisabled]}
                      disabled={!boneType || riskLoading}
                      onPress={handleCalcRisk}
                      data-testid="calc-risk-btn"
                    >
                      {riskLoading ? (
                        <ActivityIndicator color={THEME.colors.textInverse} size="small" />
                      ) : (
                        <>
                          <Ionicons
                            name="shield-checkmark"
                            size={18}
                            color={THEME.colors.textInverse}
                          />
                          <Text style={ms.riskBtnText}>Calculate Risk</Text>
                        </>
                      )}
                    </TouchableOpacity>
                  </>
                )}

                {riskResult && (
                  <View
                    style={[
                      ms.riskResultBox,
                      {
                        backgroundColor:
                          riskResult.risk_level === "Low"
                            ? THEME.colors.successLight
                            : riskResult.risk_level === "Moderate"
                              ? THEME.colors.warningLight
                              : THEME.colors.dangerLight,
                        borderColor:
                          riskResult.risk_level === "Low"
                            ? THEME.colors.success
                            : riskResult.risk_level === "Moderate"
                              ? THEME.colors.warningBorder
                              : THEME.colors.danger,
                      },
                    ]}
                  >
                    <Ionicons
                      name={
                        riskResult.risk_level === "Low"
                          ? "shield-checkmark"
                          : "alert-circle"
                      }
                      size={24}
                      color={
                        riskResult.risk_level === "Low"
                          ? THEME.colors.success
                          : riskResult.risk_level === "Moderate"
                            ? THEME.colors.warning
                            : THEME.colors.danger
                      }
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={ms.riskLevel}>
                        {riskResult.risk_level} Risk
                      </Text>
                      <Text style={ms.riskScore}>
                        Score: {riskResult.total_score}/
                        {riskResult.max_score || 18}
                      </Text>
                    </View>
                  </View>
                )}
                {riskResult?.medical_warnings?.length > 0 && (
                  <View
                    style={{
                      backgroundColor: THEME.colors.warningLight,
                      borderRadius: 10,
                      padding: 10,
                      marginTop: 8,
                      borderLeftWidth: 3,
                      borderLeftColor: THEME.colors.warningBorder,
                    }}
                  >
                    {riskResult.medical_warnings.map((w: string, i: number) => (
                      <Text
                        key={i}
                        style={{
                          fontSize: 12,
                          color: THEME.colors.brown,
                          marginBottom:
                            i < riskResult.medical_warnings.length - 1 ? 4 : 0,
                        }}
                      >
                        {"\u26A0"} {w}
                      </Text>
                    ))}
                  </View>
                )}
                {riskResult?.suggested_actions?.length > 0 && (
                  <View
                    style={{
                      backgroundColor: THEME.colors.primaryLight,
                      borderRadius: 10,
                      padding: 10,
                      marginTop: 8,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: "700",
                        color: THEME.colors.primary,
                        marginBottom: 4,
                      }}
                    >
                      Suggested Actions
                    </Text>
                    {riskResult.suggested_actions.map(
                      (a: string, i: number) => (
                        <Text
                          key={i}
                          style={{
                            fontSize: 12,
                            color: THEME.colors.textBody,
                            marginBottom: 2,
                          }}
                        >
                          {"\u2022"} {a}
                        </Text>
                      ),
                    )}
                  </View>
                )}

                {/* AI Explain Recommendation */}
                {selectedImplant && riskResult && (
                  <View style={{ marginTop: 10 }}>
                    <TouchableOpacity accessibilityRole="button"
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: 8,
                        backgroundColor: THEME.colors.primaryDark,
                        borderRadius: 12,
                        paddingVertical: 12,
                        paddingHorizontal: 16,
                        opacity: aiExplaining ? 0.7 : 1,
                      }}
                      onPress={async () => {
                        if (aiExplaining) return;
                        setAiExplaining(true);
                        setAiExplanation("");
                        try {
                          const res = await api.post(
                            "/ai/explain-recommendation",
                            { procedure_id: procedureId, implant_index: 0 },
                          );
                          setAiExplanation(res.data.explanation);
                        } catch (e: any) {
                          notify(
                            "Error",
                            e.response?.data?.detail ||
                              "Failed to generate explanation",
                          );
                        } finally {
                          setAiExplaining(false);
                        }
                      }}
                      disabled={aiExplaining}
                      data-testid="ai-explain-btn"
                    >
                      {aiExplaining ? (
                        <ActivityIndicator color={THEME.colors.textInverse} size="small" />
                      ) : (
                        <Ionicons name="sparkles" size={18} color={THEME.colors.textInverse} />
                      )}
                      <Text
                        style={{
                          color: THEME.colors.textInverse,
                          fontSize: 14,
                          fontWeight: "700",
                        }}
                      >
                        Explain Recommendation
                      </Text>
                    </TouchableOpacity>
                    {aiExplanation ? (
                      <View
                        style={{
                          marginTop: 10,
                          backgroundColor: THEME.colors.primaryLight,
                          borderRadius: 12,
                          padding: 14,
                          borderLeftWidth: 3,
                          borderLeftColor: THEME.colors.primary,
                        }}
                      >
                        <View
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 6,
                            marginBottom: 6,
                          }}
                        >
                          <Ionicons name="sparkles" size={14} color={THEME.colors.primary} />
                          <Text
                            style={{
                              fontSize: 12,
                              fontWeight: "700",
                              color: THEME.colors.primary,
                            }}
                          >
                            Implanr AI
                          </Text>
                        </View>
                        <Text
                          style={{
                            fontSize: 12,
                            color: THEME.colors.textBody,
                            lineHeight: 18,
                          }}
                        >
                          {aiExplanation}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                )}

                <View style={ms.navRow}>
                  <BackButton onPress={() => setStep(3)} />
                  <TouchableOpacity accessibilityRole="button"
                    style={[ms.confirmBtn, ms.nextBtnFlex]}
                    onPress={handleConfirm}
                    data-testid="confirm-implant-btn"
                  >
                    <Ionicons name="checkmark-circle" size={20} color={THEME.colors.textInverse} />
                    <Text style={ms.confirmBtnText}>
                      {editItem ? "Update" : "Add"} Implant
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}
          </ScrollView>
        )}
      </View>

      {/* System Dropdown Modal */}
      <Modal
        visible={showSystemDD}
        animationType="slide"
        transparent
        onRequestClose={() => setShowSystemDD(false)}
      >
<ToastHost />
        <View style={ms.ddOverlay}>
          <View style={ms.ddModal}>
            <View style={ms.ddHeader}>
              <Text style={ms.ddHeaderTitle}>Select Implant System</Text>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close" onPress={() => setShowSystemDD(false)}>
                <Ionicons name="close" size={24} color={THEME.colors.text} />
              </TouchableOpacity>
            </View>
            <View style={ms.ddSearchRow}>
              <Ionicons name="search" size={18} color={THEME.colors.textMuted} />
              <TextInput accessibilityLabel="Search brand or system"
                style={ms.ddSearchInput}
                value={systemSearch}
                onChangeText={setSystemSearch}
                placeholder="Search brand or system..."
                autoFocus
              />
            </View>
            <FlatList
              data={systems
                .filter((s: ImplantSystem) => {
                  if (!systemSearch.trim()) return true;
                  const q = systemSearch.toLowerCase();
                  return (
                    s.brand.toLowerCase().includes(q) ||
                    s.system.toLowerCase().includes(q)
                  );
                })
                .sort((a: ImplantSystem, b: ImplantSystem) => {
                  // Primary: always alphabetical by brand + system
                  return `${a.brand} ${a.system}`.localeCompare(
                    `${b.brand} ${b.system}`,
                  );
                })}
              keyExtractor={(item, i) => `${item.brand}-${item.system}-${i}`}
              renderItem={({ item }) => {
                const isSel =
                  selectedSystem?.brand === item.brand &&
                  selectedSystem?.system === item.system;
                const isRestricted =
                  item.restricted_teeth &&
                  position &&
                  !item.restricted_teeth.includes(position);
                const isToothIndicated =
                  item.indicated_teeth &&
                  position &&
                  item.indicated_teeth.includes(position);
                const isProcMatch =
                  !!caseProcedureType &&
                  (item.indicated_procedures || []).some((p: string) =>
                    siteProcedureNames.includes(p),
                  );
                return (
                  <TouchableOpacity accessibilityRole="button"
                    style={[
                      ms.ddItem,
                      isSel && ms.ddItemSelected,
                      isRestricted && ms.ddItemRestricted,
                    ]}
                    onPress={() => {
                      if (isRestricted) {
                        notify(
                          "Not Indicated",
                          `This system is not indicated for tooth ${position}.`,
                        );
                        return;
                      }
                      setSelectedSystem(item);
                      setShowSystemDD(false);
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <View
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          flexWrap: "wrap",
                          gap: 6,
                        }}
                      >
                        <Text
                          style={[
                            ms.ddItemTitle,
                            isRestricted && { color: THEME.colors.textMuted },
                          ]}
                        >
                          {item.brand} - {item.system}
                        </Text>
                        {isProcMatch && (
                          <View style={ms.matchBadge}>
                            <Text style={ms.matchBadgeText}>Indicated</Text>
                          </View>
                        )}
                        {isToothIndicated && (
                          <View style={ms.toothBadge}>
                            <Text style={ms.toothBadgeText}>
                              Tooth {position}
                            </Text>
                          </View>
                        )}
                        {isRestrictedHeight &&
                          RESTRICTED_HEIGHT_P1.includes(
                            `${item.brand}|${item.system}`,
                          ) && (
                            <View style={ms.restrictedP1Badge}>
                              <Text style={ms.restrictedP1BadgeText}>
                                Short Implant
                              </Text>
                            </View>
                          )}
                      </View>
                      <Text style={ms.ddItemSub}>
                        {item.count} sizes | D: {item.diameters[0]}-
                        {item.diameters[item.diameters.length - 1]}mm
                      </Text>
                      {item.indication ? (
                        <Text style={ms.ddItemIndication}>
                          {item.indication}
                        </Text>
                      ) : null}
                    </View>
                    {isSel && (
                      <Ionicons
                        name="checkmark-circle"
                        size={22}
                        color={THEME.colors.primary}
                      />
                    )}
                  </TouchableOpacity>
                );
              }}
            />
          </View>
        </View>
      </Modal>
    </View>
  );
}

// ── Mini FDI Dental Chart (compact) ────────────────────────
function MiniDentalChart({
  selected,
  disabled,
  onSelect,
  allowedTeeth,
}: {
  selected: string;
  disabled: string[];
  onSelect: (t: string) => void;
  /** When provided, teeth NOT in this list render as locked/grey and are unselectable. */
  allowedTeeth?: string[];
}) {
  const isAllowed = (t: string): boolean => {
    if (!Array.isArray(allowedTeeth)) return true; // no constraint
    return allowedTeeth.includes(t);
  };
  const renderRow = (left: string[], right: string[], label: string) => (
    <View style={dc.row}>
      <Text style={dc.label}>{label}</Text>
      <View style={dc.teeth}>
        {left.map((t) => {
          const isSel = selected === t;
          const isDis = disabled.includes(t);
          const isLocked = !isAllowed(t);
          return (
            <TouchableOpacity accessibilityRole="button"
              key={t}
              style={[
                dc.tooth,
                isSel && dc.toothSel,
                isDis && dc.toothDis,
                isLocked && dc.toothLocked,
              ]}
              onPress={() => !isDis && !isLocked && onSelect(t)}
              disabled={isDis || isLocked}
            >
              <Text
                style={[
                  dc.toothNum,
                  isSel && dc.toothNumSel,
                  isDis && dc.toothNumDis,
                  isLocked && dc.toothNumLocked,
                ]}
              >
                {t}
              </Text>
            </TouchableOpacity>
          );
        })}
        <View style={dc.midline} />
        {right.map((t) => {
          const isSel = selected === t;
          const isDis = disabled.includes(t);
          const isLocked = !isAllowed(t);
          return (
            <TouchableOpacity accessibilityRole="button"
              key={t}
              style={[
                dc.tooth,
                isSel && dc.toothSel,
                isDis && dc.toothDis,
                isLocked && dc.toothLocked,
              ]}
              onPress={() => !isDis && !isLocked && onSelect(t)}
              disabled={isDis || isLocked}
            >
              <Text
                style={[
                  dc.toothNum,
                  isSel && dc.toothNumSel,
                  isDis && dc.toothNumDis,
                  isLocked && dc.toothNumLocked,
                ]}
              >
                {t}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
  return (
    <View style={dc.container}>
      {renderRow(UPPER_RIGHT, UPPER_LEFT, "Upper")}
      <View style={dc.jawLine} />
      {renderRow(LOWER_RIGHT, LOWER_LEFT, "Lower")}
    </View>
  );
}

const dc = StyleSheet.create({
  container: {
    backgroundColor: THEME.colors.surfaceSubtle,
    borderRadius: 12,
    padding: 12,
    marginVertical: 8,
  },
  row: { marginVertical: 4 },
  label: { fontSize: 12, color: THEME.colors.textMuted, fontWeight: "600", marginBottom: 4 },
  teeth: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
  },
  midline: {
    width: 2,
    height: 24,
    backgroundColor: THEME.colors.borderStrong,
    marginHorizontal: 4,
  },
  jawLine: { height: 2, backgroundColor: THEME.colors.borderStrong, marginVertical: 4 },
  tooth: {
    width: 28,
    height: 28,
    borderRadius: 6,
    backgroundColor: THEME.colors.surfaceMuted,
    alignItems: "center",
    justifyContent: "center",
    marginHorizontal: 1,
    borderWidth: 1,
    borderColor: THEME.colors.borderStrong,
  },
  toothSel: { backgroundColor: THEME.colors.primary, borderColor: THEME.colors.primary },
  toothDis: { backgroundColor: THEME.colors.dangerBorder, borderColor: THEME.colors.dangerBorder },
  toothLocked: {
    backgroundColor: THEME.colors.surfaceMuted,
    borderColor: THEME.colors.borderStrong,
    opacity: 0.55,
  },
  toothNum: { fontSize: 12, fontWeight: "700", color: THEME.colors.textBody },
  toothNumSel: { color: THEME.colors.textInverse },
  toothNumDis: { color: THEME.colors.danger },
  toothNumLocked: { color: THEME.colors.textMuted },
});

// ── Styles ─────────────────────────────────────────────────
const st = StyleSheet.create({
  container: { marginBottom: 12 },
  // iter-Jun-2026 (v7): centered narrow card for Zygoma-case implant cards
  zygCenteredCard: { alignSelf: "center", width: "100%", maxWidth: 380 },
  zygDivider: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 14,
    marginBottom: 8,
    paddingHorizontal: 12,
    alignSelf: "center",
    width: "100%",
    maxWidth: 420,
  },
  zygDividerLine: { flex: 1, height: 1, backgroundColor: THEME.colors.borderStrong },
  zygDividerText: {
    fontSize: 12,
    fontWeight: "700",
    color: THEME.colors.purple,
    marginHorizontal: 10,
    letterSpacing: 0.4,
  },
  loadingBox: {
    backgroundColor: THEME.colors.surface,
    padding: 20,
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "center",
    gap: 8,
  },
  loadingText: { fontSize: 14, color: THEME.colors.textSecondary },
  header: {
    backgroundColor: THEME.colors.surface,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.borderLight,
  },
  headerLeft: { flexDirection: "row", alignItems: "center", gap: 8 },
  headerTitle: { fontSize: 16, fontWeight: "700", color: THEME.colors.text },
  badge: {
    backgroundColor: THEME.colors.primary,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  badgeText: { color: THEME.colors.textInverse, fontSize: 12, fontWeight: "600" },
  implantCard: {
    backgroundColor: THEME.colors.surface,
    marginTop: 1,
    padding: 14,
    position: "relative",
  },
  implantCardInactive: { backgroundColor: THEME.colors.surfaceSubtle, opacity: 0.72 },
  textMuted: { color: THEME.colors.textMuted },
  inactiveNote: {
    fontSize: 12,
    color: THEME.colors.dangerDark,
    fontStyle: "italic",
    marginTop: 3,
    fontWeight: "600",
  },
  revisionNote: {
    fontSize: 12,
    color: THEME.colors.success,
    fontStyle: "italic",
    marginTop: 3,
    fontWeight: "600",
  },
  statusBadge: {
    position: "absolute",
    top: 8,
    right: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    zIndex: 2,
  },
  statusBadgeActive: { backgroundColor: THEME.colors.success },
  statusBadgeInactive: { backgroundColor: THEME.colors.iconMuted },
  statusBadgeText: {
    color: THEME.colors.textInverse,
    fontSize: 11,
    fontWeight: "800",
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  statusChip: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  statusChipActive: { backgroundColor: THEME.colors.success },
  statusChipInactive: { backgroundColor: THEME.colors.iconMuted },
  statusChipEnded: { backgroundColor: THEME.colors.danger },
  statusChipText: {
    color: THEME.colors.textInverse,
    fontSize: 11,
    fontWeight: "800",
    textTransform: "uppercase",
    letterSpacing: 0.3,
  },
  implantCardEnded: {
    backgroundColor: THEME.colors.dangerLight,
    opacity: 0.85,
    borderLeftWidth: 3,
    borderLeftColor: THEME.colors.danger,
  },
  inactiveHistoryChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: THEME.colors.borderStrong,
    backgroundColor: THEME.colors.surfaceMuted,
  },
  inactiveHistoryText: {
    fontSize: 12,
    color: THEME.colors.textMuted,
    fontWeight: "700",
    letterSpacing: 0.2,
  },
  // iter-351: Compare-revision chip
  compareChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: THEME.colors.primaryMuted,
    backgroundColor: THEME.colors.primaryLight,
  },
  compareChipText: {
    fontSize: 11,
    color: THEME.colors.primaryDark,
    fontWeight: "800",
    letterSpacing: 0.2,
  },
  // iter-350: Site group header + revision chip (Q1-a + Q2-a)
  siteGroupHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 14,
    marginBottom: 2,
    paddingHorizontal: 4,
  },
  siteGroupDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: THEME.colors.primaryDark,
  },
  siteGroupText: {
    fontSize: 12,
    fontWeight: "800",
    color: THEME.colors.primaryDark,
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
  siteGroupLine: { flex: 1, height: 1, backgroundColor: THEME.colors.borderStrong },
  revChip: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: THEME.colors.primaryLight,
    borderWidth: 1,
    borderColor: THEME.colors.primaryMuted,
  },
  revChipText: {
    fontSize: 11,
    fontWeight: "800",
    color: THEME.colors.primaryDark,
    letterSpacing: 0.4,
  },
  implantCardHeader: { flexDirection: "row", alignItems: "center", gap: 10 },
  positionBadge: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: THEME.colors.primaryLight,
    alignItems: "center",
    justifyContent: "center",
  },
  positionText: { fontSize: 14, fontWeight: "700", color: THEME.colors.primary },
  implantInfo: { flex: 1 },
  implantTitle: { fontSize: 14, fontWeight: "600", color: THEME.colors.text },
  implantSpecs: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 2 },
  riskBadge: { borderRadius: 8, paddingHorizontal: 10, paddingVertical: 4 },
  riskBadgeText: { fontSize: 11, fontWeight: "700" },
  implantDetails: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 8,
    paddingLeft: 48,
  },
  detailText: {
    fontSize: 12,
    color: THEME.colors.textMuted,
    backgroundColor: THEME.colors.background,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 4,
  },
  torqueRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: THEME.colors.warningLight,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
  },
  torqueText: { fontSize: 12, color: THEME.colors.warning, fontWeight: "500" },
  torqueValue: { fontSize: 13, fontWeight: "700", color: THEME.colors.warning },
  implantActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
    marginTop: 10,
    paddingLeft: 48,
    paddingRight: 8,
  },
  editBtn: { flexDirection: "row", alignItems: "center", gap: 4 },
  editBtnText: { fontSize: 12, color: THEME.colors.primary, fontWeight: "600" },
  deleteBtn: { flexDirection: "row", alignItems: "center", gap: 4 },
  deleteBtnText: { fontSize: 12, color: THEME.colors.danger, fontWeight: "600" },
  protocolBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: THEME.colors.primaryLight,
    borderRadius: 6,
    padding: 6,
    paddingHorizontal: 10,
  },
  protocolBtnText: { fontSize: 12, color: THEME.colors.primary, fontWeight: "600" },
  inlineProtocol: {
    marginTop: 10,
    backgroundColor: THEME.colors.background,
    borderRadius: 8,
    padding: 10,
    borderWidth: 1,
    borderColor: THEME.colors.border,
  },
  inlineProtocolHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 8,
  },
  inlineProtocolTitle: {
    fontSize: 13,
    fontWeight: "600",
    color: THEME.colors.primary,
    flex: 1,
  },
  protocolStepRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 6,
  },
  protocolStepBadge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: THEME.colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  protocolStepBadgeText: { fontSize: 11, color: THEME.colors.textInverse, fontWeight: "700" },
  protocolDrillText: { fontSize: 13, fontWeight: "600", color: THEME.colors.text },
  kitSeparator: {
    backgroundColor: THEME.colors.primaryLight,
    borderRadius: 8,
    paddingVertical: 6,
    paddingHorizontal: 12,
    marginTop: 10,
    marginBottom: 6,
    borderLeftWidth: 3,
    borderLeftColor: THEME.colors.primary,
  },
  kitSeparatorText: { fontSize: 13, fontWeight: "700", color: THEME.colors.primary },
  protocolMetaText: { fontSize: 12, color: THEME.colors.textMuted },
  emptyState: {
    backgroundColor: THEME.colors.surface,
    padding: 30,
    alignItems: "center",
    gap: 8,
  },
  emptyText: { fontSize: 15, fontWeight: "600", color: THEME.colors.textMuted },
  emptySubtext: { fontSize: 12, color: THEME.colors.textMuted },
  addButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    marginHorizontal: 16,
    marginTop: 12,
    padding: 14,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: THEME.colors.primary,
    borderStyle: "dashed",
  },
  addButtonText: { fontSize: 14, fontWeight: "600", color: THEME.colors.primary },

  // "Pending Implant Selection" block — quick-start cards seeded from Phase 1 missing teeth
  pendingWrap: {
    marginHorizontal: 16,
    marginTop: 12,
    padding: 12,
    backgroundColor: THEME.colors.goldLight,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: THEME.colors.goldBorder,
  },
  pendingHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 8,
    flexWrap: "wrap",
  },
  pendingHeaderText: {
    fontSize: 12,
    fontWeight: "800",
    color: THEME.colors.warning,
    letterSpacing: 0.3,
  },
  pendingHint: {
    fontSize: 12,
    color: THEME.colors.brown,
    fontStyle: "italic",
    flex: 1,
    textAlign: "right",
  },
  pendingRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  pendingChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: THEME.colors.warningBorder,
    backgroundColor: THEME.colors.warningLight,
  },
  pendingChipText: {
    fontSize: 11,
    fontWeight: "800",
    color: THEME.colors.warning,
    letterSpacing: 0.3,
  },
  // ── Bridge nudge modal styles ──
  bridgeBackdrop: {
    flex: 1,
    backgroundColor: "rgba(13,71,161,0.45)",
    justifyContent: "center",
    padding: 24,
  },
  bridgeSheet: {
    backgroundColor: THEME.colors.surface,
    borderRadius: 16,
    padding: 22,
    shadowColor: THEME.colors.black,
    shadowOpacity: 0.18,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  bridgeTitle: {
    fontSize: 17,
    fontWeight: "800",
    color: THEME.colors.primaryDark,
    marginBottom: 4,
  },
  bridgeBody: { fontSize: 13.5, color: THEME.colors.textBody, lineHeight: 19 },
  bridgeBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  bridgeBtnGhost: {
    borderWidth: 1.5,
    borderColor: THEME.colors.borderStrong,
    backgroundColor: THEME.colors.surface,
  },
  bridgeBtnGhostText: { fontSize: 13.5, fontWeight: "700", color: THEME.colors.textSecondary },
  bridgeBtnPrimary: { backgroundColor: THEME.colors.primary },
  bridgeBtnPrimaryText: { fontSize: 13.5, fontWeight: "700", color: THEME.colors.textInverse },
  bridgeMaterialRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: THEME.colors.border,
    marginTop: 8,
    backgroundColor: THEME.colors.surfaceSubtle,
  },
  bridgeMaterialText: { fontSize: 14, fontWeight: "600", color: THEME.colors.textBody },
});

const ms = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.colors.background },
  closeBtn: { padding: 8 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: THEME.colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.border,
  },
  headerTitle: { fontSize: 18, fontWeight: "700", color: THEME.colors.text },
  stepIndicator: { fontSize: 14, color: THEME.colors.textMuted, fontWeight: "600" },
  scroll: { padding: 16 },
  stepTitle: {
    fontSize: 20,
    fontWeight: "700",
    color: THEME.colors.text,
    marginBottom: 16,
  },
  recBox: {
    backgroundColor: THEME.colors.primaryLight,
    borderRadius: 10,
    padding: 12,
    marginTop: 10,
  },
  recTitle: { fontSize: 14, fontWeight: "600", color: THEME.colors.primary },
  recText: { fontSize: 12, color: THEME.colors.primary, marginTop: 4 },
  nextBtn: {
    backgroundColor: THEME.colors.primary,
    borderRadius: 12,
    padding: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginTop: 20,
  },
  nextBtnFlex: { flex: 1 },
  nextBtnText: { color: THEME.colors.textInverse, fontSize: 16, fontWeight: "600" },
  btnDisabled: { opacity: 0.4 },
  modeRow: { flexDirection: "row", gap: 8, marginBottom: 16 },
  modeBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    padding: 12,
    borderRadius: 10,
    backgroundColor: THEME.colors.surfaceMuted,
  },
  modeBtnActive: { backgroundColor: THEME.colors.primary },
  modeBtnText: { fontSize: 14, fontWeight: "600", color: THEME.colors.textSecondary },
  modeBtnTextActive: { color: THEME.colors.textInverse },
  dropdown: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderWidth: 1,
    borderColor: THEME.colors.borderStrong,
    borderRadius: 10,
    padding: 14,
    backgroundColor: THEME.colors.surface,
    marginBottom: 12,
  },
  ddText: { fontSize: 15, color: THEME.colors.text, flex: 1 },
  ddPlaceholder: { fontSize: 15, color: THEME.colors.textMuted, flex: 1 },
  systemOptionsBox: {
    backgroundColor: THEME.colors.background,
    borderWidth: 1,
    borderColor: THEME.colors.primaryBorder,
    borderRadius: 10,
    padding: 12,
    marginBottom: 12,
  },
  systemOptionsTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: THEME.colors.primary,
    marginBottom: 8,
  },
  systemOptionsGrid: { flexDirection: "row", gap: 12 },
  systemOptionsCol: { flex: 1 },
  systemOptionsLabel: {
    fontSize: 12,
    fontWeight: "600",
    color: THEME.colors.textSecondary,
    marginBottom: 4,
  },
  systemOptionsValues: { fontSize: 13, color: THEME.colors.text, fontWeight: "500" },
  systemOptionsCount: {
    fontSize: 11,
    color: THEME.colors.textMuted,
    marginTop: 8,
    fontStyle: "italic",
  },
  inputLabel: {
    fontSize: 14,
    fontWeight: "600",
    color: THEME.colors.textBody,
    marginTop: 12,
    marginBottom: 6,
  },
  input: {
    borderWidth: 1,
    borderColor: THEME.colors.borderStrong,
    borderRadius: 10,
    padding: 12,
    fontSize: 16,
    backgroundColor: THEME.colors.surface,
  },
  procChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 10,
    borderRadius: 8,
    marginBottom: 4,
    backgroundColor: THEME.colors.background,
  },
  procChipActive: { backgroundColor: THEME.colors.primaryLight },
  procChipText: { fontSize: 13, color: THEME.colors.textSecondary },
  procChipTextActive: { color: THEME.colors.primary, fontWeight: "600" },
  boneTypeRow: { flexDirection: "row", gap: 8 },
  boneTypeBtn: {
    flex: 1,
    alignItems: "center",
    padding: 12,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: THEME.colors.borderStrong,
    backgroundColor: THEME.colors.surface,
  },
  boneTypeBtnActive: { borderColor: THEME.colors.primary, backgroundColor: THEME.colors.primaryLight },
  boneTypeBtnText: { fontSize: 14, fontWeight: "700", color: THEME.colors.textSecondary },
  boneTypeBtnTextActive: { color: THEME.colors.primary },
  navRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginTop: 20,
  },
  backBtn: { flexDirection: "row", alignItems: "center", gap: 4, padding: 12 },
  backBtnText: { fontSize: 14, color: THEME.colors.textSecondary, fontWeight: "600" },
  noResults: { fontSize: 14, color: THEME.colors.textMuted, textAlign: "center", padding: 20 },
  implantOption: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: THEME.colors.border,
    backgroundColor: THEME.colors.surface,
    marginBottom: 8,
  },
  implantOptionSelected: { borderColor: THEME.colors.primary, backgroundColor: THEME.colors.background },
  implantName: { fontSize: 14, fontWeight: "600", color: THEME.colors.text },
  implantSpec: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 2 },
  matchHeader: {
    fontSize: 15,
    fontWeight: "700",
    color: THEME.colors.text,
    marginBottom: 10,
    marginTop: 4,
  },
  showMoreBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 12,
    marginTop: 4,
    borderRadius: 8,
    backgroundColor: THEME.colors.primarySubtle,
  },
  showMoreText: { fontSize: 14, fontWeight: "600", color: THEME.colors.primary },
  bestBadge: {
    backgroundColor: THEME.colors.successLight,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  safetyChip: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    marginTop: 4,
    borderWidth: 1,
  },
  safetyChipBlocked: { backgroundColor: THEME.colors.dangerLight, borderColor: THEME.colors.dangerBorder },
  safetyChipWarn: { backgroundColor: THEME.colors.warningLight, borderColor: THEME.colors.warningBorder },
  safetyChipText: { fontSize: 11, fontWeight: "700", letterSpacing: 0.2 },
  bestBadgeText: { fontSize: 11, fontWeight: "700", color: THEME.colors.success },
  summaryCard: {
    backgroundColor: THEME.colors.surface,
    borderRadius: 12,
    padding: 16,
    marginBottom: 16,
  },
  summaryLabel: {
    fontSize: 12,
    color: THEME.colors.textMuted,
    fontWeight: "600",
    marginTop: 8,
  },
  summaryValue: {
    fontSize: 15,
    fontWeight: "600",
    color: THEME.colors.text,
    marginTop: 2,
  },
  riskBtn: {
    backgroundColor: THEME.colors.primary,
    borderRadius: 12,
    padding: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginTop: 12,
  },
  riskBtnText: { color: THEME.colors.textInverse, fontSize: 15, fontWeight: "600" },
  riskResultBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 12,
    borderWidth: 1.5,
    padding: 14,
    marginTop: 12,
  },
  riskLevel: { fontSize: 16, fontWeight: "700" },
  riskScore: { fontSize: 12, color: THEME.colors.textSecondary, marginTop: 2 },
  confirmBtn: {
    backgroundColor: THEME.colors.success,
    borderRadius: 12,
    padding: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  confirmBtnText: { color: THEME.colors.textInverse, fontSize: 16, fontWeight: "700" },
  ddOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "center",
    padding: 20,
  },
  ddModal: {
    backgroundColor: THEME.colors.surface,
    borderRadius: 16,
    maxHeight: "80%",
    overflow: "hidden",
  },
  ddHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.border,
  },
  ddHeaderTitle: { fontSize: 18, fontWeight: "600" },
  ddSearchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 12,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.borderLight,
  },
  ddSearchInput: { flex: 1, fontSize: 15, padding: 8 },
  ddItem: {
    flexDirection: "row",
    alignItems: "center",
    padding: 14,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.borderLight,
  },
  ddItemSelected: { backgroundColor: THEME.colors.background },
  ddItemRestricted: { opacity: 0.4 },
  ddItemTitle: { fontSize: 14, fontWeight: "600", color: THEME.colors.text },
  ddItemSub: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 2 },
  ddItemIndication: {
    fontSize: 12,
    color: THEME.colors.primary,
    marginTop: 4,
    fontStyle: "italic",
    lineHeight: 15,
  },
  matchBadge: {
    backgroundColor: THEME.colors.successLight,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: THEME.colors.successBorder,
  },
  matchBadgeText: { fontSize: 11, fontWeight: "700", color: THEME.colors.success },
  toothBadge: {
    backgroundColor: THEME.colors.warningLight,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: THEME.colors.warningBorder,
  },
  toothBadgeText: { fontSize: 11, fontWeight: "700", color: THEME.colors.warning },
  indicationBanner: {
    flexDirection: "row",
    alignItems: "flex-start",
    backgroundColor: THEME.colors.primaryLight,
    borderRadius: 8,
    padding: 10,
    marginTop: 8,
    marginBottom: 4,
    gap: 8,
  },
  indicationBannerText: {
    flex: 1,
    fontSize: 13,
    color: THEME.colors.primary,
    fontWeight: "500",
    lineHeight: 18,
  },
  restrictedBanner: {
    flexDirection: "row",
    alignItems: "flex-start",
    backgroundColor: THEME.colors.warningLight,
    borderRadius: 10,
    padding: 12,
    marginBottom: 12,
    gap: 8,
    borderWidth: 1,
    borderColor: THEME.colors.warningBorder,
  },
  restrictedBannerText: {
    flex: 1,
    fontSize: 12,
    color: THEME.colors.warning,
    fontWeight: "500",
    lineHeight: 17,
  },
  cautionBanner: {
    flexDirection: "row",
    alignItems: "flex-start",
    backgroundColor: THEME.colors.dangerLight,
    borderRadius: 10,
    padding: 12,
    marginBottom: 12,
    gap: 8,
    borderWidth: 1,
    borderColor: THEME.colors.dangerBorder,
  },
  cautionBannerText: {
    flex: 1,
    fontSize: 12,
    color: THEME.colors.dangerDark,
    fontWeight: "500",
    lineHeight: 17,
  },
  restrictedP1Badge: {
    backgroundColor: THEME.colors.warningLight,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: THEME.colors.warningBorder,
  },
  restrictedP1BadgeText: { fontSize: 11, fontWeight: "700", color: THEME.colors.warning },
  // Narrow Ridge & Treatment Protocol styles
  narrowRidgeBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 10,
    padding: 12,
    marginTop: 10,
    borderWidth: 1,
  },
  narrowRidgeLabel: { fontSize: 13, fontWeight: "700" },
  narrowRidgeSubtext: { fontSize: 12, color: THEME.colors.textSecondary, marginTop: 2 },
  // Treatment Protocol Display (Step 3)
  treatmentProtocolCard: {
    borderRadius: 12,
    padding: 14,
    marginBottom: 14,
    borderWidth: 1.5,
    backgroundColor: THEME.colors.surface,
  },
  treatmentProtocolHeader: { marginBottom: 10 },
  treatmentProtocolBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 16,
    alignSelf: "flex-start",
  },
  treatmentProtocolBadgeText: {
    fontSize: 12,
    fontWeight: "700",
    color: THEME.colors.textInverse,
  },
  treatmentClassRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 8,
    padding: 10,
    marginBottom: 10,
  },
  treatmentClassLabel: { fontSize: 14, fontWeight: "700" },
  treatmentClassSub: { fontSize: 12, color: THEME.colors.textSecondary, marginTop: 1 },
  treatmentRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  treatmentRowLabel: { fontSize: 13, fontWeight: "600", color: THEME.colors.textBody },
  treatmentRowValue: { fontSize: 13, color: THEME.colors.textBody, flex: 1 },
  treatmentSection: { marginTop: 6, paddingLeft: 4, marginBottom: 6 },
  treatmentSectionTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: THEME.colors.textBody,
    marginBottom: 6,
  },
  treatmentProtocolItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 3,
  },
  treatmentProtocolDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: THEME.colors.primary,
  },
  treatmentProtocolItemText: { fontSize: 13, color: THEME.colors.textBody },
  treatmentRecommendBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    backgroundColor: THEME.colors.primaryLight,
    borderRadius: 8,
    padding: 10,
    marginTop: 8,
  },
  treatmentRecommendText: {
    flex: 1,
    fontSize: 12,
    color: THEME.colors.primary,
    fontWeight: "600",
    lineHeight: 17,
  },
  treatmentWarnings: { marginTop: 8 },
  treatmentWarningRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 6,
    backgroundColor: THEME.colors.goldLight,
    borderRadius: 6,
    padding: 8,
    marginBottom: 4,
    borderLeftWidth: 3,
  },
  treatmentWarningText: {
    flex: 1,
    fontSize: 12,
    color: THEME.colors.textBody,
    lineHeight: 16,
  },
  narrowNoOptionsWarning: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: THEME.colors.warningLight,
    borderRadius: 10,
    padding: 12,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: THEME.colors.warningBorder,
  },
  narrowNoOptionsText: {
    flex: 1,
    fontSize: 12,
    color: THEME.colors.warning,
    fontWeight: "600",
    lineHeight: 17,
  },
  blockedCard: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: THEME.colors.dangerLight,
    borderRadius: 16,
    padding: 30,
    marginVertical: 20,
    borderWidth: 1.5,
    borderColor: THEME.colors.dangerBorder,
    gap: 12,
  },
  blockedTitle: { fontSize: 18, fontWeight: "700", color: THEME.colors.dangerDark },
  blockedText: {
    fontSize: 14,
    color: THEME.colors.brown,
    textAlign: "center",
    lineHeight: 20,
  },
  // High Constraint Mode styles
  highConstraintCard: {
    borderRadius: 12,
    padding: 14,
    marginBottom: 14,
    borderWidth: 2,
    backgroundColor: THEME.colors.surface,
  },
  highConstraintBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 16,
    alignSelf: "flex-start",
    marginBottom: 10,
  },
  highConstraintBadgeText: { fontSize: 12, fontWeight: "700", color: THEME.colors.textInverse },
  highConstraintRegion: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 10,
    backgroundColor: THEME.colors.background,
    borderRadius: 8,
    padding: 8,
  },
  highConstraintRegionText: {
    fontSize: 13,
    fontWeight: "600",
    color: THEME.colors.textBody,
  },
  highConstraintOptions: { marginBottom: 8 },
  highConstraintOption: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 4,
  },
  highConstraintOptionLabel: {
    fontSize: 12,
    fontWeight: "700",
    color: THEME.colors.textBody,
    width: 80,
  },
  highConstraintOptionValue: { fontSize: 13, color: THEME.colors.textBody, flex: 1 },
  highConstraintRecItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 3,
    paddingLeft: 4,
  },
  highConstraintRecDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: THEME.colors.primary,
  },
  highConstraintRecText: { fontSize: 13, color: THEME.colors.textBody },
  highConstraintWarnRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 6,
    backgroundColor: THEME.colors.goldLight,
    borderRadius: 6,
    padding: 8,
    marginTop: 4,
    borderLeftWidth: 3,
  },
  highConstraintWarnText: {
    flex: 1,
    fontSize: 12,
    color: THEME.colors.textBody,
    lineHeight: 16,
  },
  // Drilling Protocol styles
  protocolBox: {
    backgroundColor: THEME.colors.surfaceSubtle,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: THEME.colors.primaryBorder,
    padding: 14,
    marginBottom: 12,
    marginTop: 4,
  },
  protocolHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 6,
  },
  protocolTitle: { fontSize: 14, fontWeight: "700", color: THEME.colors.primary },
  protocolSubtitle: { fontSize: 12, color: THEME.colors.textSecondary, marginBottom: 8 },
  protocolDiameterLabel: {
    fontSize: 12,
    fontWeight: "600",
    color: THEME.colors.textBody,
    marginBottom: 8,
    backgroundColor: THEME.colors.primaryLight,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
    alignSelf: "flex-start",
    overflow: "hidden",
  },
  protocolStep: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    marginBottom: 8,
  },
  protocolStepNum: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: THEME.colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  protocolStepNumText: { color: THEME.colors.textInverse, fontSize: 11, fontWeight: "700" },
  protocolDrill: { fontSize: 13, fontWeight: "600", color: THEME.colors.text },
  protocolDetail: { fontSize: 12, color: THEME.colors.textSecondary, marginTop: 1 },
  protocolNote: {
    fontSize: 12,
    color: THEME.colors.textMuted,
    fontStyle: "italic",
    marginTop: 2,
  },
  kitSeparator: {
    backgroundColor: THEME.colors.primaryLight,
    borderRadius: 8,
    paddingVertical: 6,
    paddingHorizontal: 12,
    marginTop: 10,
    marginBottom: 6,
    borderLeftWidth: 3,
    borderLeftColor: THEME.colors.primary,
  },
  kitSeparatorText: { fontSize: 13, fontWeight: "700", color: THEME.colors.primary },
  protocolPreviewCard: {
    backgroundColor: THEME.colors.surfaceSubtle,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: THEME.colors.primaryBorder,
    marginTop: 16,
    marginBottom: 8,
    overflow: "hidden",
  },
  protocolPreviewHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 14,
    flexWrap: "wrap",
    gap: 4,
  },
  protocolPreviewTitle: { fontSize: 15, fontWeight: "700", color: THEME.colors.primary },
  protocolPreviewSub: { fontSize: 12, color: THEME.colors.textSecondary, fontWeight: "500" },
  protocolPreviewBody: {
    paddingHorizontal: 14,
    paddingBottom: 14,
    borderTopWidth: 1,
    borderTopColor: THEME.colors.borderLight,
    paddingTop: 10,
  },
  protocolPreviewBone: {
    fontSize: 12,
    fontWeight: "600",
    color: THEME.colors.textBody,
    marginBottom: 10,
    backgroundColor: THEME.colors.primaryLight,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
    alignSelf: "flex-start",
  },
});
