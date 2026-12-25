import { clinicRoleLabel, isClinic, term, tt } from '@/utils/clinic';
import { THEME } from '@/constants/theme';
import { ErrorState } from '@/components/ListState';
import { loadErrorText } from '@/utils/loadError';
import React, { useState, useMemo, useCallback, useEffect } from "react";
import { View, Text, StyleSheet, RefreshControl, ActivityIndicator, Image, useWindowDimensions } from "react-native";
import { TouchableOpacity } from "@/components/Touchable";
import ScrollView from "@/components/KeyboardAwareScrollView";
import { SafeAreaView } from "react-native-safe-area-context";
import { Calendar } from "react-native-calendars";
import { format } from "date-fns";
import { followupWaitsFor } from "../../utils/followups";
import api from "../../utils/api";
import { useAuth } from "../../contexts/AuthContext";
import { STATUS_COLORS, STATUS_LABELS } from "../../constants/checklist";
import { useRouter, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { RecentActivityWidget } from "../../components/RecentActivityWidget";
import { PatientConsentSection } from "../../components/PatientConsentSection";
import { ScheduledCasesSection } from "../../components/ScheduledCasesSection";
import { NurseHomeCalendar } from "../../components/NurseHomeCalendar";
import WhatsNewBadge from "../../components/WhatsNewBadge";
import PulsingDoubleArrow from "../../components/onboarding/primitives/PulsingDoubleArrow";
import AskImplanrAIFab from "../../components/AskImplanrAIFab";
import SmartTipBanner from "../../components/SmartTipBanner";
import {
  getDepartmentBadgeColors,
  resolveUserDepartments,
  DepartmentItem,
} from "../../utils/departmentBadge";
import AssistingTodayStrip from "../../components/AssistingTodayStrip";
import { HIDE_COMMERCE } from "../../utils/storePolicy";
import { TAB_BAR_CLEARANCE } from "../../constants/tabBar";
import { notify } from '../../utils/toast';
import NurseTodayPanel from "../../components/NurseTodayPanel";

// ── Status helpers ────────────────────────────────────────
const ACTION_NEEDED_MAP: Record<
  string,
  { label: string; icon: string; color: string }
> = {
  phase1_approved: {
    label: "Submit Phase 2 surgical data",
    icon: "medkit-outline",
    color: THEME.colors.success,
  },
  phase2_approved: {
    label: "Submit Phase 3 data",
    icon: "pulse-outline",
    color: THEME.colors.primary,
  },
  stage2_surgical_approved: {
    label: "Submit Phase 4 Step 1",
    icon: "construct-outline",
    color: THEME.colors.success,
  },
  stage2_prosthetic_step1_approved: {
    label: "Submit Phase 4 Step 2",
    icon: "checkmark-done-outline",
    color: THEME.colors.teal,
  },
  rejected: {
    label: "Review rejection and revise",
    icon: "alert-circle-outline",
    color: THEME.colors.danger,
  },
  stage2_surgical_rejected: {
    label: "Review rejection and revise",
    icon: "alert-circle-outline",
    color: THEME.colors.danger,
  },
  stage2_prosthetic_rejected: {
    label: "Review rejection and revise",
    icon: "alert-circle-outline",
    color: THEME.colors.danger,
  },
};

const PENDING_STATUSES = [
  "pending_phase1",
  "pending_phase2",
  "pending_stage2_surgical",
  "pending_stage2_prosthetic",
  "pending_final_delivery",
];

// Phases where the supervisor and the In-Charge each approve separately.
const DUAL_APPROVAL_FLAGS: Record<string, [string, string]> = {
  pending_phase1: ["supervisor_phase1_approved", "implant_incharge_phase1_approved"],
  pending_phase2: ["supervisor_phase2_approved", "implant_incharge_phase2_approved"],
};

/**
 * True when THIS user still has to approve the case. Mirrors the server's
 * _check_user_approval_rights: only the supervisor / In-Charge NAMED on the
 * case approve (or an In-Charge who created it with no other supervisor).
 * Other faculty can see department cases but must not get them as
 * "Needs your approval". A half already given (dual-approval phases) drops
 * the case from that person's list while the other approver is pending.
 */
function needsMyApproval(p: any, userId?: string | null): boolean {
  if (!userId || !PENDING_STATUSES.includes(p.status)) return false;
  const sup = p.supervisor_id ? String(p.supervisor_id) : "";
  const inc = p.implant_incharge_id ? String(p.implant_incharge_id) : "";
  const creator = p.created_by_id ? String(p.created_by_id) : "";
  const isSup = sup === userId;
  const isInc = inc === userId;
  const selfCreated =
    ["implant_incharge", "chief_dentist"].includes(p.created_by_role) &&
    creator === userId &&
    (!sup || sup === userId);
  if (!isSup && !isInc && !selfCreated) return false;
  const flags = DUAL_APPROVAL_FLAGS[p.status];
  if (!flags) return true;
  const supDone = !!p[flags[0]];
  const incDone = !!p[flags[1]];
  if (selfCreated || (isSup && isInc)) return !(supDone && incDone);
  return (isSup && !supDone) || (isInc && !incDone);
}

// A draft belongs on Home only for the person who created it.
function isMyDraft(p: any, userId?: string | null): boolean {
  if (p.status !== "draft" || !userId) return false;
  const owner = p.created_by_id || p.student_id;
  return String(owner || "") === String(userId);
}

function getPhaseFromStatus(status: string): number {
  if (["draft", "pending_phase1"].includes(status)) return 1;
  if (["phase1_approved", "pending_phase2"].includes(status)) return 2;
  if (["phase2_approved", "pending_stage2_surgical"].includes(status)) return 3;
  if (
    [
      "stage2_surgical_approved",
      "pending_stage2_prosthetic",
      "stage2_prosthetic_step1_approved",
      "pending_final_delivery",
    ].includes(status)
  )
    return 4;
  if (status === "completed") return 5;
  return 0;
}

// ── Shared Components ─────────────────────────────────────
function Header({ user, router }: any) {
  const getRoleColor = (role: string) => {
    switch (role) {
      case "administrator":
        return THEME.colors.purple;
      case "supervisor":
        return THEME.colors.primary;
      case "implant_incharge":
        return THEME.colors.warning;
      case "student":
        return THEME.colors.success;
      default:
        return THEME.colors.textMuted;
    }
  };

  const getRoleBadgeColors = (role: string) => {
    switch (role) {
      case "administrator":
        return { bg: THEME.colors.purpleLight, border: THEME.colors.purpleBorder };
      case "supervisor":
        return { bg: THEME.colors.primaryLight, border: THEME.colors.primaryBorder };
      case "implant_incharge":
        return { bg: THEME.colors.warningLight, border: THEME.colors.warningBorder };
      case "student":
        return { bg: THEME.colors.successLight, border: THEME.colors.successBorder };
      default:
        return { bg: THEME.colors.surfaceMuted, border: THEME.colors.borderStrong };
    }
  };

  const getRoleIconName = (role: string): any => {
    switch (role) {
      case "administrator":
        return "shield-checkmark";
      case "supervisor":
        return "school";
      case "implant_incharge":
        return "medkit";
      case "student":
        return "person";
      default:
        return "star";
    }
  };

  const getOverlayIconName = (role: string): any => {
    switch (role) {
      case "administrator":
        return "key";
      case "supervisor":
        return "ribbon";
      case "implant_incharge":
        return "pulse";
      case "student":
        return "school";
      default:
        return "person";
    }
  };

  const getInitials = (name: string) =>
    name
      .split(" ")
      .map((n) => n[0])
      .join("")
      .toUpperCase()
      .slice(0, 2);

  const getRoleLabel = (role: string) => {
    const own = clinicRoleLabel(role);
    if (own) return own;
    switch (role) {
      case "student":
        return term("Postgraduate Student");
      case "supervisor":
        return term("Supervisor");
      case "implant_incharge":
        return term("Implant In-Charge");
      case "administrator":
        return "Administrator";
      default:
        return role;
    }
  };

  const role = user?.role || "";
  const roleColor = getRoleColor(role);
  const badgeColors = getRoleBadgeColors(role);
  const roleIcon = getRoleIconName(role);
  const overlayIcon = getOverlayIconName(role);

  return (
    <View style={s.headerCard} data-testid="dashboard-header">
      {/* Top Section: User Info on left, Avatar on right */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "flex-start",
          justifyContent: "space-between",
          width: "100%",
        }}
      >
        <View style={{ flex: 1, paddingRight: 12 }}>
          {/* Welcome Row */}
          <View style={s.welcomeRow}>
            <View style={s.welcomeIconContainer}>
              <Ionicons name="person-outline" size={12} color={THEME.colors.primary} />
            </View>
            <Text style={s.greeting}>Welcome back,</Text>
          </View>

          {/* User Name */}
          <Text style={s.userName} data-testid="dashboard-user-name">
            {user?.name}
          </Text>

          {/* Decorative Line */}
          <View style={[s.decorLine, { backgroundColor: roleColor }]} />

          {/* Org Row */}
          {user?.org_name ? (
            <View style={s.orgContainer}>
              <View style={s.orgIconContainer}>
                <Ionicons name="business" size={18} color={THEME.colors.primaryDark} />
              </View>
              <Text style={s.orgName} data-testid="dashboard-org-name">
                {user.org_name}
              </Text>
            </View>
          ) : null}
        </View>

        {/* Avatar with Ring Border & Overlay Badge */}
        <TouchableOpacity accessibilityRole="button"
          onPress={() => router.push("/profile")}
          data-testid="dashboard-profile-avatar"
          style={s.avatarWrapper}
        >
          <View style={[s.avatarRing, { borderColor: roleColor }]}>
            {user?.profile_photo ? (
              <Image
                source={{ uri: user.profile_photo }}
                style={s.avatarImage}
              />
            ) : (
              <View
                style={[
                  s.avatarFallbackContainer,
                  { backgroundColor: roleColor },
                ]}
              >
                <Text style={s.avatarInitialsText}>
                  {getInitials(user?.name || "U")}
                </Text>
              </View>
            )}
          </View>
          <View style={[s.avatarOverlayBadge, { backgroundColor: roleColor }]}>
            <Ionicons name={overlayIcon} size={10} color={THEME.colors.textInverse} />
          </View>
        </TouchableOpacity>
      </View>

      {/* Full-width Badges Section Below Top Row */}
      <View style={{ width: "100%", marginTop: 6 }}>
        {/* Department Badge Pill(s) */}
        {user?.department_name ||
        (user?.departments && user.departments.length > 0) ||
        user?.role === "implant_incharge" ? (
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              alignItems: "center",
              gap: 6,
              marginBottom: 6,
            }}
            data-testid="dashboard-department-badge"
          >
            {resolveUserDepartments(user).map(
              (d: DepartmentItem, idx: number) => {
                const badgeColors = getDepartmentBadgeColors(
                  d.department_color,
                );
                return (
                  <View
                    key={d.department_id || idx}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 6,
                      alignSelf: "flex-start",
                      backgroundColor: badgeColors.bg,
                      borderWidth: 1,
                      borderColor: badgeColors.border,
                      paddingHorizontal: 10,
                      paddingVertical: 4,
                      borderRadius: 20,
                    }}
                  >
                    <View
                      style={{
                        width: 8,
                        height: 8,
                        borderRadius: 4,
                        backgroundColor: badgeColors.dot,
                      }}
                    />
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: "700",
                        color: badgeColors.text,
                        letterSpacing: 0.3,
                      }}
                    >
                      {d.department_name || term("All Departments")}
                    </Text>
                  </View>
                );
              },
            )}
          </View>
        ) : null}

        {/* Role Badge Pill(s) */}
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 6,
            marginBottom: 6,
          }}
        >
          <View
            style={[
              s.roleBadgeCard,
              {
                backgroundColor: badgeColors.bg,
                borderColor: badgeColors.border,
              },
            ]}
          >
            <View
              style={[s.roleBadgeIconCircle, { backgroundColor: roleColor }]}
            >
              <Ionicons name={roleIcon} size={11} color={THEME.colors.textInverse} />
            </View>
            <Text style={[s.roleBadgeCardText, { color: roleColor }]}>
              {getRoleLabel(role).toUpperCase()}
            </Text>
          </View>
          {user?.is_admin && (
            <View
              style={[
                s.roleBadgeCard,
                { backgroundColor: THEME.colors.goldLight, borderColor: THEME.colors.goldBorder },
              ]}
              data-testid="dashboard-org-admin-badge"
            >
              <View
                style={[s.roleBadgeIconCircle, { backgroundColor: THEME.colors.gold }]}
              >
                <Ionicons name="star" size={11} color={THEME.colors.textInverse} />
              </View>
              <Text style={[s.roleBadgeCardText, { color: THEME.colors.gold }]}>
                ORG ADMIN
              </Text>
            </View>
          )}
        </View>

        <WhatsNewBadge />
      </View>
    </View>
  );
}

// Display labels for the two daily procedure slots (see PROCEDURE_TIME_SLOTS).
const SLOT_LABELS: Record<string, string> = {
  "10:00": "10:00 AM",
  "14:00": "2:00 PM",
};

// "HH:MM" (24h) -> "10:00 AM" — used for custom/open-mode slot times that
// aren't in the fixed SLOT_LABELS map above.
const formatTimeLabel = (t: string): string => {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(t);
  if (!m) return t;
  let h = parseInt(m[1], 10);
  const suffix = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  return `${h}:${m[2]} ${suffix}`;
};

type DaySlots = {
  slots: Record<string, { scheduled_by: string; procedure_type: string; count?: number }>;
  total: number | null;
  /** seats across the day's slots (total × seats per slot) */
  capacity?: number | null;
  /** bookings that day (a slot with 3 chairs can hold 3) */
  booked?: number;
};

const dayBooked = (day?: DaySlots) =>
  day?.booked ?? Object.keys(day?.slots || {}).length;
const dayCapacity = (day?: DaySlots) => day?.capacity ?? day?.total ?? null;

function ProcedureCalendar({
  procedures,
  selectedDate,
  setSelectedDate,
  router,
}: any) {
  // Org-wide slot occupancy — every role sees which dates/slots are booked:
  // orange dot = partially booked, red dot = fully booked. Two different
  // rules for "fully booked" depending on the org's scheduling mode:
  //   default/custom — all configured slots for that day are taken (`total`
  //                     is a real fixed count from the backend).
  //   open           — no fixed capacity to compare against, so red kicks in
  //                     past a flat headcount instead (5+ bookings/day).
  const HEAVY_BOOKING_THRESHOLD = 5;
  const [slotDays, setSlotDays] = useState<Record<string, DaySlots>>({});
  const [schedMode, setSchedMode] = useState<"default" | "custom" | "open">(
    "default",
  );
  const [visibleMonth, setVisibleMonth] = useState<string>(
    (selectedDate || format(new Date(), "yyyy-MM-dd")).slice(0, 7),
  );
  // Re-fetch on every screen focus (not just when the visible month changes)
  // so a slot freed by a cancellation/deletion elsewhere shows up the moment
  // the user comes back to this screen, instead of requiring an app restart.
  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      api
        .get(`/procedures/slots-month/${visibleMonth}`)
        .then((res) => {
          if (cancelled) return;
          // Replace this month's days outright — merging kept days whose last
          // booking was deleted / archived / cancelled showing a stale dot.
          setSlotDays((prev) => {
            const next: Record<string, DaySlots> = {};
            for (const [d, v] of Object.entries(prev)) {
              if (!d.startsWith(`${visibleMonth}-`)) next[d] = v;
            }
            return { ...next, ...(res.data?.days || {}) };
          });
          if (res.data?.mode) setSchedMode(res.data.mode);
        })
        .catch(() => {}); // dots are best-effort; calendar still works without them
      return () => {
        cancelled = true;
      };
    }, [visibleMonth]),
  );

  const isFullyBooked = (booked: number, total: number | null): boolean =>
    schedMode === "open"
      ? booked >= HEAVY_BOOKING_THRESHOLD
      : total != null && booked >= total;

  // Calendar dots show ONLY slot occupancy (booked vs available for that
  // day) — no per-procedure status dot.
  const markedDates: Record<string, any> = {};
  Object.entries(slotDays).forEach(([date, day]) => {
    const booked = dayBooked(day);
    if (!booked) return;
    markedDates[date] = {
      marked: true,
      dots: [
        {
          key: "slot-occupancy",
          color: isFullyBooked(booked, dayCapacity(day)) ? THEME.colors.danger : THEME.colors.warning,
        },
      ],
    };
  });
  if (selectedDate) {
    markedDates[selectedDate] = {
      ...markedDates[selectedDate],
      selected: true,
      selectedColor: THEME.colors.primary,
    };
  }
  const procsForDate = procedures.filter(
    (p: any) => p.procedure_date === selectedDate,
  );
  const selectedDay = slotDays[selectedDate];
  const slotsForDate = Object.entries(selectedDay?.slots || {}).sort(
    ([a], [b]) => a.localeCompare(b),
  );

  return (
    <>
      <View style={s.calendarCard}>
        <Calendar
          current={selectedDate}
          onDayPress={(day: any) => setSelectedDate(day.dateString)}
          onMonthChange={(m: any) =>
            setVisibleMonth(`${m.year}-${String(m.month).padStart(2, "0")}`)
          }
          markedDates={markedDates}
          markingType="multi-dot"
          theme={{
            todayTextColor: THEME.colors.primary,
            selectedDayBackgroundColor: THEME.colors.primary,
            arrowColor: THEME.colors.primary,
          }}
        />
      </View>
      <View style={s.section}>
        <Text accessibilityRole="header" style={[s.sectionTitle, { marginBottom: 12 }]}>
          {format(new Date(selectedDate), "MMM dd, yyyy")}
        </Text>
        {slotsForDate.length > 0 &&
          (() => {
            const total = dayCapacity(selectedDay);
            const bookedCount = dayBooked(selectedDay);
            const perSeat = (selectedDay?.capacity ?? null) !== (selectedDay?.total ?? null);
            const fullyBooked = isFullyBooked(bookedCount, total);
            return (
              <View style={s.slotInfoCard} data-testid="booked-slots-info">
                <Text style={s.slotInfoHeader}>
                  {total != null
                    ? `${bookedCount} of ${total} ${perSeat ? "seat" : "slot"}${total === 1 ? "" : "s"} booked`
                    : `${bookedCount} booking${bookedCount === 1 ? "" : "s"} today`}
                </Text>
                {slotsForDate.map(([t, info]: any) => (
                  <View key={t} style={s.slotInfoRow}>
                    <View
                      style={[
                        s.slotDot,
                        {
                          backgroundColor: fullyBooked ? THEME.colors.danger : THEME.colors.warning,
                        },
                      ]}
                    />
                    <Text style={s.slotInfoText}>
                      <Text style={{ fontWeight: "700" }}>
                        {SLOT_LABELS[t] || formatTimeLabel(t)}
                      </Text>
                      {(info.count || 1) > 1 ? ` — ${info.count} booked, latest by ` : " — booked by "}
                      {info.scheduled_by || "Unknown"}
                      {info.procedure_type ? ` · ${info.procedure_type}` : ""}
                    </Text>
                  </View>
                ))}
              </View>
            );
          })()}
        {procsForDate.length === 0 ? (
          <View style={s.emptyCard}>
            <Ionicons name="calendar-outline" size={28} color={THEME.colors.iconMuted} />
            <Text style={s.emptyText}>No procedures scheduled</Text>
          </View>
        ) : (
          procsForDate.map((proc: any) => (
            <TouchableOpacity accessibilityRole="button"
              key={proc.id}
              style={s.procCard}
              onPress={() => router.push(`/procedures/${proc.id}`)}
            >
              <View style={s.procCardHeader}>
                <Text style={s.procPatient}>{proc.patient_name}</Text>
                <View
                  style={[
                    s.statusChip,
                    {
                      backgroundColor:
                        STATUS_COLORS[
                          proc.status as keyof typeof STATUS_COLORS
                        ] || THEME.colors.iconMuted,
                    },
                  ]}
                >
                  <Text style={s.statusChipText}>
                    {STATUS_LABELS[proc.status as keyof typeof STATUS_LABELS] ||
                      proc.status}
                  </Text>
                </View>
              </View>
              <View style={{ flexDirection: "row", gap: 16, marginTop: 4 }}>
                <Text style={s.procDetail}>
                  <Ionicons name="time-outline" size={12} color={THEME.colors.iconMuted} />{" "}
                  {proc.procedure_time}
                </Text>
                <Text style={s.procDetail}>
                  <Ionicons name="location-outline" size={12} color={THEME.colors.iconMuted} />{" "}
                  Site: {proc.implant_site}
                </Text>
              </View>
              <View style={{ marginTop: 4 }}>
                <Text style={s.procDetail}>
                  <Ionicons name="person-outline" size={12} color={THEME.colors.iconMuted} />{" "}
                  Scheduled by:{" "}
                  {proc.created_by_name || proc.student_name || "—"}
                </Text>
              </View>
            </TouchableOpacity>
          ))
        )}
      </View>
    </>
  );
}

// ── Student Dashboard ─────────────────────────────────────
function StudentDashboard({
  stats,
  procedures,
  selectedDate,
  setSelectedDate,
  router,
  layoutMode = "mobile",
}: any) {
  const [approvingDraftId, setApprovingDraftId] = useState<string | null>(null);

  const actionNeeded = useMemo(
    () =>
      procedures.filter(
        (p: any) => ACTION_NEEDED_MAP[p.status] && p.status !== "draft",
      ),
    [procedures],
  );
  const draftCases = useMemo(
    () => procedures.filter((p: any) => p.status === "draft"),
    [procedures],
  );

  const handleSendForApproval = async (procId: string) => {
    setApprovingDraftId(procId);
    try {
      await api.post(`/procedures/${procId}/request-phase1-approval`);
      notify("Sent", "Case sent for Phase 1 approval.");
    } catch (err: any) {
      notify("Error", String(err.response?.data?.detail || "Failed"));
    } finally {
      setApprovingDraftId(null);
    }
  };

  // Recent remarks from procedures
  const recentRemarks = useMemo(() => {
    const remarks: any[] = [];
    procedures.forEach((p: any) => {
      const fields = [
        {
          key: "phase2_supervisor_notes",
          phase: "Phase 2",
          role: term("Supervisor"),
        },
        { key: "phase2_incharge_notes", phase: "Phase 2", role: term("In-Charge") },
        {
          key: "phase3_supervisor_notes",
          phase: "Phase 3",
          role: term("Supervisor"),
        },
        { key: "phase3_incharge_notes", phase: "Phase 3", role: term("In-Charge") },
        {
          key: "phase4_step1_supervisor_notes",
          phase: "Phase 4",
          role: term("Supervisor"),
        },
        {
          key: "phase4_step1_incharge_notes",
          phase: "Phase 4",
          role: term("In-Charge"),
        },
        {
          key: "phase4_step2_supervisor_notes",
          phase: "Phase 4",
          role: term("Supervisor"),
        },
        {
          key: "phase4_step2_incharge_notes",
          phase: "Phase 4",
          role: term("In-Charge"),
        },
      ];
      fields.forEach((f) => {
        if (p[f.key])
          remarks.push({
            patient: p.patient_name,
            text: p[f.key],
            phase: f.phase,
            role: f.role,
            id: p.id,
          });
      });
    });
    return remarks.slice(0, 5);
  }, [procedures]);

  return (
    <>
      {layoutMode !== "tablet-right" && (
        <>
          {/* Stats */}
          <View style={s.statsRow}>
            <StatCard
              label="Active"
              value={stats.total - (stats.completed || 0) - stats.rejected}
              color={THEME.colors.primary}
              icon="pulse"
              onPress={() => router.push("/procedures")}
            />
            <StatCard
              label="Pending"
              value={stats.pending}
              color={THEME.colors.warning}
              icon="hourglass"
              onPress={() =>
                router.push({
                  pathname: "/procedures",
                  params: { filter: "pending" },
                })
              }
            />
            <StatCard
              label="Done"
              value={stats.completed || stats.approved}
              color={THEME.colors.success}
              icon="checkmark-circle"
              onPress={() =>
                router.push({
                  pathname: "/procedures",
                  params: { filter: "completed" },
                })
              }
            />
            <StatCard
              label="Rejected"
              value={stats.rejected}
              color={THEME.colors.danger}
              icon="close-circle"
              onPress={() =>
                router.push({
                  pathname: "/procedures",
                  params: { filter: "rejected" },
                })
              }
            />
          </View>

          {/* Action Needed */}
          {actionNeeded.length > 0 && (
            <View style={s.section}>
              <View style={s.sectionHeader}>
                <Ionicons name="flash" size={18} color={THEME.colors.warning} />
                <Text accessibilityRole="header" style={[s.sectionTitle, { color: THEME.colors.warning }]}>
                  Action Needed ({actionNeeded.length})
                </Text>
              </View>
              {actionNeeded.slice(0, 4).map((proc: any) => {
                const info = ACTION_NEEDED_MAP[proc.status];
                return (
                  <TouchableOpacity accessibilityRole="button"
                    key={proc.id}
                    style={s.actionCard}
                    onPress={() => router.push(`/procedures/${proc.id}`)}
                    data-testid={`action-card-${proc.id}`}
                  >
                    <View
                      style={[
                        s.actionIconWrap,
                        { backgroundColor: info.color + "18" },
                      ]}
                    >
                      <Ionicons
                        name={info.icon as any}
                        size={20}
                        color={info.color}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.actionPatient}>{proc.patient_name}</Text>
                      <Text style={s.actionLabel}>{info.label}</Text>
                    </View>
                    <Ionicons
                      name="chevron-forward"
                      size={18}
                      color={THEME.colors.iconMuted}
                    />
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          {/* Draft Cases */}
          {draftCases.length > 0 && (
            <View style={s.section} data-testid="draft-cases-section">
              <View style={s.sectionHeader}>
                <Ionicons
                  name="document-text-outline"
                  size={18}
                  color={THEME.colors.textSecondary}
                />
                <Text accessibilityRole="header" style={s.sectionTitle}>Drafts ({draftCases.length})</Text>
              </View>
              {draftCases.slice(0, 5).map((proc: any) => (
                <View
                  key={proc.id}
                  style={s.draftCard}
                  data-testid={`draft-card-${proc.id}`}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={s.draftPatient}>{proc.patient_name}</Text>
                    <Text style={s.draftSub}>
                      {proc.implant_procedure_type} - {proc.procedure_date}
                    </Text>
                  </View>
                  <TouchableOpacity accessibilityRole="button"
                    style={s.continueBtn}
                    onPress={() =>
                      router.push(`/(tabs)/new-procedure?draftId=${proc.id}`)
                    }
                    data-testid={`draft-continue-btn-${proc.id}`}
                  >
                    <Ionicons name="play-circle" size={14} color={THEME.colors.textInverse} />
                    <Text style={s.continueBtnText}>Continue</Text>
                  </TouchableOpacity>
                </View>
              ))}
            </View>
          )}

          {/* Faculty Remarks */}
          {recentRemarks.length > 0 && (
            <View style={s.section}>
              <View style={s.sectionHeader}>
                <Ionicons
                  name="chatbubble-ellipses-outline"
                  size={18}
                  color={THEME.colors.purple}
                />
                <Text accessibilityRole="header" style={[s.sectionTitle, { color: THEME.colors.purple }]}>
                  {term("Faculty Remarks")}
                </Text>
              </View>
              {recentRemarks.map((r, idx) => (
                <TouchableOpacity accessibilityRole="button"
                  key={idx}
                  style={s.remarkCard}
                  onPress={() => router.push(`/procedures/${r.id}`)}
                >
                  <View
                    style={{
                      flexDirection: "row",
                      justifyContent: "space-between",
                      marginBottom: 4,
                    }}
                  >
                    <Text style={s.remarkPhase}>
                      {r.phase} - {r.role}
                    </Text>
                    <Text style={s.remarkPatient}>{r.patient}</Text>
                  </View>
                  <Text style={s.remarkText} numberOfLines={2}>
                    "{r.text}"
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          )}
        </>
      )}

      {layoutMode !== "tablet-left" && (
        <ProcedureCalendar
          procedures={procedures}
          selectedDate={selectedDate}
          setSelectedDate={setSelectedDate}
          router={router}
        />
      )}
    </>
  );
}

// ── Supervisor Dashboard ──────────────────────────────────
// ── Home "Insights" tiles ────────────────────────────────────────────
// Replaces the long Student / Supervisor / In-Charge performance lists and
// the Departments preview on Home: one tap-to-open tile per area, each with
// one key figure. The full leaderboards live on their own screens.
const APPROVAL_PREVIEW = 3;

type InsightTile = {
  key: string;
  icon: any;
  color: string;
  bg: string;
  title: string;
  figure?: string;
  sub?: string;
  route: string;
};

function InsightsTiles({
  router,
  stats,
  variant,
}: {
  router: any;
  stats: any;
  variant: "incharge" | "supervisor";
}) {
  const { user } = useAuth();
  const isAdmin = !!user?.is_admin;
  const [deptCount, setDeptCount] = useState<number | null>(null);
  useEffect(() => {
    if (!isAdmin || isClinic()) return;
    let alive = true;
    api
      .get("/departments")
      .then((r) => { if (alive) setDeptCount((r.data?.departments || []).length); })
      .catch(() => {});
    return () => { alive = false; };
  }, [isAdmin]);

  const students = (stats.student_stats || []).filter((x: any) => x.student_name);
  const supervisors = (stats.supervisor_stats || []).filter((x: any) => x.supervisor_name);
  const incharges = (stats.incharge_stats || []).filter((x: any) => x.incharge_name);
  const sum = (rows: any[], k: string) => rows.reduce((a, r) => a + (Number(r[k]) || 0), 0);
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
  // Each In-Charge row's "total" is every case in their department(s), and a
  // department can have several In-Charges, so summing rows counts it once
  // per In-Charge. Count each department once instead.
  const inchargeCaseTotal = (() => {
    const byDept = new Map<string, number>();
    let unknown = 0;
    for (const ic of incharges) {
      const depts = (ic.departments || []).filter((d: any) => d?.department_id && d.total != null);
      if (depts.length === 0) { unknown = Math.max(unknown, Number(ic.total) || 0); continue; }
      for (const d of depts) byDept.set(d.department_id, Number(d.total) || 0);
    }
    let n = unknown;
    byDept.forEach((v) => { n += v; });
    return n;
  })();

  const tiles: InsightTile[] = [];
  // Clinics have no departments or students, and one Chief Dentist or two.
  const college = !isClinic();
  if (college && isAdmin && variant === "incharge") {
    tiles.push({
      key: "departments", icon: "business-outline", color: THEME.colors.gold, bg: THEME.colors.goldLight,
      title: term("Departments & Units"),
      figure: deptCount == null ? undefined : String(deptCount),
      sub: term("Stats by department & role"), route: "/admin/department-stats",
    });
  }
  if (college) tiles.push({
    key: "students", icon: "school-outline", color: THEME.colors.primary, bg: THEME.colors.primaryLight,
    title: term("Students"), figure: String(students.length),
    sub: variant === "supervisor"
      ? `${sum(students, "under_me")} cases under you`
      : `${sum(students, "active")} active cases`,
    route: "/admin/students-performance",
  });
  if (variant === "incharge" && (college || supervisors.length > 0)) {
    tiles.push({
      key: "supervisors", icon: "ribbon-outline", color: THEME.colors.purple, bg: THEME.colors.purpleLight,
      title: term("Supervisors"), figure: String(supervisors.length),
      sub: `${sum(supervisors, "pending")} pending reviews`, route: "/admin/supervisors-performance",
    });
  }
  if (college && isAdmin && incharges.length > 0) {
    tiles.push({
      key: "incharges", icon: "medal-outline", color: THEME.colors.teal, bg: THEME.colors.tealLight,
      title: term("In-Charges"), figure: String(incharges.length),
      sub: `${inchargeCaseTotal} cases`, route: "/admin/incharges-performance",
    });
  }
  tiles.push({
    key: "analytics", icon: "stats-chart-outline", color: THEME.colors.success, bg: THEME.colors.successLight,
    title: "Analytics", figure: stats.total != null ? String(stats.total) : undefined,
    sub: stats.completed != null ? `${stats.completed} completed` : "Procedure overview",
    route: "/analytics/procedure-overview",
  });
  tiles.push({
    key: "maintenance", icon: "repeat-outline", color: THEME.colors.teal, bg: THEME.colors.tealLight,
    title: "Maintenance", sub: "Recalls and follow-up", route: "/maintenance",
  });
  tiles.push({
    key: "survival", icon: "analytics-outline", color: THEME.colors.primaryDark, bg: THEME.colors.primaryLight,
    title: "Survival", sub: "Implant outcomes", route: "/admin/survival-analytics",
  });

  return (
    <View style={s.section} data-testid="home-insights">
      <View style={s.sectionHeader}>
        <Ionicons name="grid-outline" size={18} color={THEME.colors.textBody} />
        <Text accessibilityRole="header" style={s.sectionTitle}>Insights</Text>
      </View>
      <View style={s.tileGrid}>
        {tiles.map((t) => (
          <TouchableOpacity
            key={t.key}
            style={s.tile}
            activeOpacity={0.75}
            onPress={() => router.push(t.route as any)}
            testID={`home-tile-${t.key}`}
            data-testid={`home-tile-${t.key}`}
            accessibilityRole="button"
            accessibilityLabel={`${t.title}${t.figure ? ` ${t.figure}` : ""}`}
          >
            <View style={s.tileTop}>
              <View style={[s.tileIcon, { backgroundColor: t.bg }]}>
                <Ionicons name={t.icon} size={18} color={t.color} />
              </View>
              {t.figure != null && <Text style={[s.tileFigure, { color: t.color }]}>{t.figure}</Text>}
            </View>
            <Text style={s.tileTitle} numberOfLines={1}>{t.title}</Text>
            {!!t.sub && <Text style={s.tileSub} numberOfLines={1}>{t.sub}</Text>}
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

// "See all" footer for the Home approvals preview → My Cases › Needs Action.
function SeeAllApprovals({ router, total }: { router: any; total: number }) {
  if (total <= APPROVAL_PREVIEW) return null;
  return (
    <TouchableOpacity accessibilityRole="button"
      style={s.showMoreBtn}
      onPress={() => router.push("/(tabs)/procedures?filter=needs_action")}
      testID="home-approvals-see-all"
    >
      <Text style={s.showMoreText}>See all {total} awaiting review</Text>
      <Ionicons name="chevron-forward" size={14} color={THEME.colors.primary} />
    </TouchableOpacity>
  );
}

/** Follow-up visits this person must review. The server works out today's team
 *  and looks at every case, not only the newest 100 in `procedures`. */
function useFollowupApprovals(procedures: any[], userId?: string) {
  const [items, setItems] = useState<any[] | null>(null);
  useEffect(() => {
    let alive = true;
    api.get("/continuity/my-approvals")
      .then((r) => { if (alive) setItems(r.data?.items || []); })
      .catch(() => { if (alive) setItems(null); });
    return () => { alive = false; };
  }, [procedures, userId]);
  return useMemo(
    () => items || procedures.filter((p: any) => followupWaitsFor(p, userId)),
    [items, procedures, userId],
  );
}

function SupervisorDashboard({
  stats,
  procedures,
  selectedDate,
  setSelectedDate,
  router,
  userId,
  layoutMode = "mobile",
}: any) {
  const pendingApproval = useMemo(
    () => procedures.filter((p: any) => needsMyApproval(p, userId)),
    [procedures, userId],
  );
  const pendingFollowups = useFollowupApprovals(procedures, userId);
  // Pre-Implant Augmentation rounds awaiting this supervisor.
  const pendingAugmentations = useMemo(
    () =>
      procedures.filter((p: any) =>
        !!userId && String(p.supervisor_id || "") === userId &&
        (p.augmentations || []).some(
          (a: any) => a.status === "pending_supervisor",
        ),
      ),
    [procedures, userId],
  );
  // Only this user's own drafts. A Phase 1 "reject with reconsideration"
  // sends the student's case back to draft, and it must not land here.
  const draftCases = useMemo(
    () => procedures.filter((p: any) => isMyDraft(p, userId)),
    [procedures, userId],
  );

  const pipeline = stats.pipeline || {};
  const pipelineTotal =
    (pipeline.phase1 || 0) +
    (pipeline.phase2 || 0) +
    (pipeline.phase3 || 0) +
    (pipeline.phase4 || 0) +
    (pipeline.completed || 0);

  const studentStats = stats.student_stats || [];

  const approvedByMe = stats.approved || 0;
  const rejectedByMe = stats.rejected || 0;
  const totalDecisions = approvedByMe + rejectedByMe;
  const approvalRate =
    totalDecisions > 0
      ? Math.round((approvedByMe / totalDecisions) * 100)
      : 100;

  return (
    <>
      {layoutMode !== "tablet-right" && (
        <>
          {/* Stats */}
          <View style={s.statsRow}>
            <StatCard
              label="To Review"
              value={stats.pending_my_approval || pendingApproval.length}
              color={THEME.colors.warning}
              icon="document-attach"
              onPress={() => router.push("/procedures")}
            />
            <StatCard
              label="Approved"
              value={stats.approved}
              color={THEME.colors.success}
              icon="checkmark-circle"
              onPress={() => router.push("/procedures")}
            />
            <StatCard
              label="Total"
              value={stats.total}
              color={THEME.colors.primary}
              icon="folder-open"
              onPress={() => router.push("/procedures")}
            />
            <StatCard
              label="Rate"
              value={`${approvalRate}%`}
              color={THEME.colors.purple}
              icon="analytics"
              onPress={() => router.push("/procedures")}
            />
          </View>

          {/* Pending Approval Queue */}
          {pendingApproval.length +
            pendingFollowups.length +
            pendingAugmentations.length >
            0 && (
            <View style={s.section}>
              <View style={s.sectionHeader}>
                <Ionicons name="clipboard-outline" size={18} color={THEME.colors.warning} />
                <Text accessibilityRole="header" style={[s.sectionTitle, { color: THEME.colors.warning }]}>
                  Pending Your Approval (
                  {pendingApproval.length +
                    pendingFollowups.length +
                    pendingAugmentations.length}
                  )
                </Text>
              </View>
              {pendingAugmentations.slice(0, APPROVAL_PREVIEW).map((proc: any) => (
                <TouchableOpacity accessibilityRole="button"
                  key={`aug-${proc.id}`}
                  style={s.approvalCard}
                  onPress={() => router.push(`/procedures/${proc.id}`)}
                  data-testid={`sup-pending-aug-${proc.id}`}
                  testID={`sup-pending-aug-${proc.id}`}
                >
                  <View
                    style={[
                      s.approvalPhaseWrap,
                      { backgroundColor: THEME.colors.borderStrong },
                    ]}
                  >
                    <Ionicons name="bandage" size={16} color={THEME.colors.brown} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.approvalPatient}>{proc.patient_name}</Text>
                    <Text style={s.approvalSub}>
                      Pre-Implant Augmentation — review required
                    </Text>
                  </View>
                  <View style={[s.reviewChip, { backgroundColor: THEME.colors.brown }]}>
                    <Text style={s.reviewChipText}>Review Now</Text>
                  </View>
                </TouchableOpacity>
              ))}
              {pendingFollowups.slice(0, Math.max(0, APPROVAL_PREVIEW - Math.min(APPROVAL_PREVIEW, pendingAugmentations.length))).map((proc: any) => (
                <TouchableOpacity accessibilityRole="button"
                  key={`fu-${proc.id}`}
                  style={s.approvalCard}
                  onPress={() => router.push(`/procedures/${proc.id}?anchor=followup` as any)}
                  data-testid={`sup-pending-followup-${proc.id}`}
                  testID={`sup-pending-followup-${proc.id}`}
                >
                  <View
                    style={[
                      s.approvalPhaseWrap,
                      { backgroundColor: THEME.colors.tealBorder },
                    ]}
                  >
                    <Ionicons name="repeat" size={16} color={THEME.colors.teal} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.approvalPatient}>{proc.patient_name}</Text>
                    <Text style={s.approvalSub}>
                      {
                        (proc.followups || []).find(
                          (f: any) => f.status !== "approved",
                        )?.label
                      }{" "}
                      — Phase 5 review
                    </Text>
                  </View>
                  <View style={[s.reviewChip, { backgroundColor: THEME.colors.teal }]}>
                    <Text style={s.reviewChipText}>Review Now</Text>
                  </View>
                </TouchableOpacity>
              ))}
              {pendingApproval.slice(0, Math.max(0, APPROVAL_PREVIEW - Math.min(APPROVAL_PREVIEW, pendingAugmentations.length + pendingFollowups.length))).map((proc: any) => {
                const phase = getPhaseFromStatus(proc.status);
                return (
                  <TouchableOpacity accessibilityRole="button"
                    key={proc.id}
                    style={s.approvalCard}
                    onPress={() => router.push(`/procedures/${proc.id}`)}
                    data-testid={`pending-card-${proc.id}`}
                  >
                    <View style={s.approvalPhaseWrap}>
                      <Text style={s.approvalPhaseNum}>P{phase}</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.approvalPatient}>{proc.patient_name}</Text>
                      <Text style={s.approvalSub}>
                        {proc.student_name} - {proc.implant_procedure_type}
                      </Text>
                    </View>
                    <PulsingDoubleArrow
                      color={THEME.colors.warning}
                      size={14}
                      delayMs={120}
                    />
                    <View style={s.reviewChip}>
                      <Text style={s.reviewChipText}>Review</Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
              <SeeAllApprovals router={router} total={pendingApproval.length + pendingFollowups.length + pendingAugmentations.length} />
            </View>
          )}

        </>
      )}

      {/* Calendar sits right under the approvals on phones (tablet keeps it
          in the right column). */}
      {layoutMode === "mobile" && (
        <ProcedureCalendar
          procedures={procedures}
          selectedDate={selectedDate}
          setSelectedDate={setSelectedDate}
          router={router}
        />
      )}

      {layoutMode !== "tablet-right" && (
        <>
          <InsightsTiles router={router} stats={stats} variant="supervisor" />

          {/* Case Pipeline */}
          <View style={s.section}>
            <View style={s.sectionHeader}>
              <Ionicons name="git-branch-outline" size={18} color={THEME.colors.primary} />
              <Text accessibilityRole="header" style={[s.sectionTitle, { color: THEME.colors.primary }]}>
                Case Pipeline
              </Text>
            </View>
            <View style={s.pipelineCard}>
              {[
                {
                  label: "Phase 1",
                  count: pipeline.phase1 || 0,
                  color: THEME.colors.textMuted,
                  phase: "1",
                },
                {
                  label: "Phase 2",
                  count: pipeline.phase2 || 0,
                  color: THEME.colors.primary,
                  phase: "2",
                },
                {
                  label: "Phase 3",
                  count: pipeline.phase3 || 0,
                  color: THEME.colors.warning,
                  phase: "3",
                },
                {
                  label: "Phase 4",
                  count: pipeline.phase4 || 0,
                  color: THEME.colors.purple,
                  phase: "4",
                },
                {
                  label: "Complete",
                  count: pipeline.completed || 0,
                  color: THEME.colors.success,
                  phase: "completed",
                },
              ].map((item, idx) => (
                <TouchableOpacity accessibilityRole="button"
                  key={idx}
                  style={s.pipelineItem}
                  onPress={() =>
                    router.push(`/(tabs)/procedures?phase=${item.phase}`)
                  }
                  data-testid={`sup-pipeline-${item.phase}`}
                >
                  <View
                    style={[
                      s.pipelineBar,
                      {
                        backgroundColor: item.color,
                        height: Math.max(
                          8,
                          pipelineTotal > 0
                            ? (item.count / pipelineTotal) * 80
                            : 8,
                        ),
                      },
                    ]}
                  />
                  <Text style={s.pipelineCount}>{item.count}</Text>
                  <Text style={s.pipelineLabel}>{item.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          {/* Draft Cases */}
          {draftCases.length > 0 && (
            <View style={s.section} data-testid="sup-draft-cases-section">
              <View style={s.sectionHeader}>
                <Ionicons
                  name="document-text-outline"
                  size={18}
                  color={THEME.colors.textSecondary}
                />
                <Text accessibilityRole="header" style={s.sectionTitle}>Drafts ({draftCases.length})</Text>
              </View>
              {draftCases.slice(0, 5).map((proc: any) => (
                <View
                  key={proc.id}
                  style={s.draftCard}
                  data-testid={`sup-draft-card-${proc.id}`}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={s.draftPatient}>{proc.patient_name}</Text>
                    <Text style={s.draftSub}>
                      {proc.implant_procedure_type} - {proc.procedure_date}
                    </Text>
                  </View>
                  <TouchableOpacity accessibilityRole="button"
                    style={s.continueBtn}
                    onPress={() =>
                      router.push(`/(tabs)/new-procedure?draftId=${proc.id}`)
                    }
                    data-testid={`sup-draft-continue-btn-${proc.id}`}
                  >
                    <Ionicons name="play-circle" size={14} color={THEME.colors.textInverse} />
                    <Text style={s.continueBtnText}>Continue</Text>
                  </TouchableOpacity>
                </View>
              ))}
            </View>
          )}
        </>
      )}

      {layoutMode === "tablet-right" && (
        <ProcedureCalendar
          procedures={procedures}
          selectedDate={selectedDate}
          setSelectedDate={setSelectedDate}
          router={router}
        />
      )}

      {layoutMode !== "tablet-right" && (
        <RecentActivityWidget router={router} limit={5} />
      )}
    </>
  );
}

// ── In-Charge / Admin Dashboard ───────────────────────────
// Org admin only — "Departments & Units" home section: a preview row per
// department / unit (members, cases, completion). Tapping a row opens the
// statistics screen with that department expanded; "View all" opens the full
// screen. Data: GET /org/department-stats (same as the stats screen).
function DepartmentsUnitsSection({ router }: { router: any }) {
  const { user } = useAuth();
  const [rows, setRows] = useState<any[] | null>(null);
  useEffect(() => {
    if (!user?.is_admin) return;
    let alive = true;
    api
      .get("/org/department-stats")
      .then((r) => { if (alive) setRows(r.data?.departments || []); })
      .catch(() => { if (alive) setRows([]); });
    return () => { alive = false; };
  }, [user?.is_admin]);
  if (!user?.is_admin || !rows || rows.length === 0) return null;
  const shown = rows.slice(0, 4);
  return (
    <View style={s.section} data-testid="home-dept-units-section">
      <View style={s.sectionHeader}>
        <Ionicons name="business-outline" size={18} color={THEME.colors.gold} />
        <Text accessibilityRole="header" style={[s.sectionTitle, { color: THEME.colors.gold }]}>{term("Departments & Units")}</Text>
      </View>
      {shown.map((d: any) => {
        const c = d.cases || {};
        const completion = c.total > 0 ? `${Math.round((c.completed / c.total) * 100)}%` : "—";
        return (
          <TouchableOpacity
            key={d.id}
            style={s.perfCard}
            activeOpacity={0.7}
            onPress={() => router.push(`/admin/department-stats?dept=${encodeURIComponent(d.id)}`)}
            data-testid={`home-dept-row-${d.id}`}
            accessibilityRole="button"
          >
            <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: d.color || THEME.colors.iconMuted, marginRight: 10 }} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Text style={[s.perfName, { flexShrink: 1 }]} numberOfLines={1}>{d.name}</Text>
                {d.is_unit && (
                  <View style={{ backgroundColor: THEME.colors.purpleLight, borderRadius: 5, paddingHorizontal: 5, paddingVertical: 1 }}>
                    <Text style={{ fontSize: 12, fontWeight: "800", color: THEME.colors.purple, letterSpacing: 0.4 }}>UNIT</Text>
                  </View>
                )}
              </View>
              <View style={s.perfStats}>
                <View style={s.perfChip}>
                  <Text style={[s.perfChipText, { color: THEME.colors.textBody }]}>{d.members_total} members</Text>
                </View>
                <View style={s.perfChip}>
                  <Text style={[s.perfChipText, { color: THEME.colors.primary }]}>{c.total || 0} cases</Text>
                </View>
                <View style={s.perfChip}>
                  <Text style={[s.perfChipText, { color: THEME.colors.warning }]}>{c.pending_approval || 0} pending</Text>
                </View>
                <View style={s.perfChip}>
                  <Text style={[s.perfChipText, { color: THEME.colors.success }]}>{completion} done</Text>
                </View>
              </View>
            </View>
            <Ionicons name="chevron-forward" size={18} color={THEME.colors.iconMuted} />
          </TouchableOpacity>
        );
      })}
      <TouchableOpacity accessibilityRole="button"
        style={s.showMoreBtn}
        onPress={() => router.push("/admin/department-stats")}
        data-testid="home-dept-view-all"
      >
        <Text style={s.showMoreText}>
          {rows.length > shown.length ? tt`View all ${rows.length} departments & units` : "View statistics by role"}
        </Text>
        <Ionicons name="chevron-forward" size={14} color={THEME.colors.primary} />
      </TouchableOpacity>
    </View>
  );
}

function InChargeDashboard({
  stats,
  procedures,
  selectedDate,
  setSelectedDate,
  router,
  layoutMode = "mobile",
}: any) {
  const pipeline = stats.pipeline || {};
  const pipelineTotal =
    (pipeline.phase1 || 0) +
    (pipeline.phase2 || 0) +
    (pipeline.phase3 || 0) +
    (pipeline.phase4 || 0) +
    (pipeline.completed || 0);
  const studentStats = stats.student_stats || [];

  const { user: me } = useAuth();
  // Only this user's own drafts (see SupervisorDashboard).
  const draftCases = useMemo(
    () => procedures.filter((p: any) => isMyDraft(p, me?.id)),
    [procedures, me?.id],
  );

  const myId = me?.id;
  const pendingApproval = useMemo(
    () => procedures.filter((p: any) => needsMyApproval(p, myId)),
    [procedures, myId],
  );
  // Only cases where this user is the named In-Charge (or no In-Charge is
  // named yet, so older cases don't get stuck).
  const isMyInchargeCase = (p: any) =>
    !!myId && (!p.implant_incharge_id || String(p.implant_incharge_id) === myId);
  const pendingFollowups = useFollowupApprovals(procedures, myId);

  // Pre-Implant Augmentation rounds awaiting this in-charge.
  const pendingAugmentations = useMemo(
    () =>
      procedures.filter((p: any) =>
        isMyInchargeCase(p) &&
        (p.augmentations || []).some(
          (a: any) =>
            a.status === "pending_incharge" ||
            (a.status === "pending_supervisor" &&
              p.supervisor_id &&
              p.supervisor_id === p.implant_incharge_id),
        ),
      ),
    [procedures, myId],
  );
  return (
    <>
      {layoutMode !== "tablet-right" && (
        <>
          {/* Stats */}
          <View style={s.statsRow}>
            <StatCard
              label="Total"
              value={stats.total}
              color={THEME.colors.primaryDark}
              icon="layers"
              onPress={() => router.push("/procedures")}
            />
            <StatCard
              label="Active"
              value={stats.total - (stats.completed || 0) - stats.rejected}
              color={THEME.colors.primary}
              icon="pulse"
              onPress={() => router.push("/procedures")}
            />
            <StatCard
              label="Done"
              value={stats.completed || 0}
              color={THEME.colors.success}
              icon="checkmark-circle"
              onPress={() => router.push("/procedures")}
            />
            <StatCard
              label="To Review"
              value={stats.pending_my_approval || 0}
              color={THEME.colors.warning}
              icon="document-attach"
              onPress={() => router.push("/procedures")}
            />
          </View>

          {/* Pending Review */}
          {pendingApproval.length +
            pendingFollowups.length +
            pendingAugmentations.length >
            0 && (
            <View style={s.section}>
              <View style={s.sectionHeader}>
                <Ionicons name="clipboard-outline" size={18} color={THEME.colors.warning} />
                <Text accessibilityRole="header" style={[s.sectionTitle, { color: THEME.colors.warning }]}>
                  Needs your approval (
                  {pendingApproval.length +
                    pendingFollowups.length +
                    pendingAugmentations.length}
                  )
                </Text>
              </View>
              {pendingAugmentations.slice(0, APPROVAL_PREVIEW).map((proc: any) => (
                <TouchableOpacity accessibilityRole="button"
                  key={`aug-${proc.id}`}
                  style={s.approvalCard}
                  onPress={() => router.push(`/procedures/${proc.id}`)}
                  data-testid={`ic-pending-aug-${proc.id}`}
                  testID={`ic-pending-aug-${proc.id}`}
                >
                  <View
                    style={[
                      s.approvalPhaseWrap,
                      { backgroundColor: THEME.colors.borderStrong },
                    ]}
                  >
                    <Ionicons name="bandage" size={16} color={THEME.colors.brown} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.approvalPatient}>{proc.patient_name}</Text>
                    <Text style={s.approvalSub}>
                      Pre-Implant Augmentation — review required
                    </Text>
                  </View>
                  <View style={[s.reviewChip, { backgroundColor: THEME.colors.brown }]}>
                    <Text style={s.reviewChipText}>Review Now</Text>
                  </View>
                </TouchableOpacity>
              ))}
              {pendingFollowups.slice(0, Math.max(0, APPROVAL_PREVIEW - Math.min(APPROVAL_PREVIEW, pendingAugmentations.length))).map((proc: any) => (
                <TouchableOpacity accessibilityRole="button"
                  key={`fu-${proc.id}`}
                  style={s.approvalCard}
                  onPress={() => router.push(`/procedures/${proc.id}?anchor=followup` as any)}
                  data-testid={`ic-pending-followup-${proc.id}`}
                  testID={`ic-pending-followup-${proc.id}`}
                >
                  <View
                    style={[
                      s.approvalPhaseWrap,
                      { backgroundColor: THEME.colors.tealBorder },
                    ]}
                  >
                    <Ionicons name="repeat" size={16} color={THEME.colors.teal} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.approvalPatient}>{proc.patient_name}</Text>
                    <Text style={s.approvalSub}>
                      {
                        (proc.followups || []).find(
                          (f: any) => f.status !== "approved",
                        )?.label
                      }{" "}
                      — Phase 5 review
                    </Text>
                  </View>
                  <View style={[s.reviewChip, { backgroundColor: THEME.colors.teal }]}>
                    <Text style={s.reviewChipText}>Review Now</Text>
                  </View>
                </TouchableOpacity>
              ))}
              {pendingApproval.slice(0, Math.max(0, APPROVAL_PREVIEW - Math.min(APPROVAL_PREVIEW, pendingAugmentations.length + pendingFollowups.length))).map((proc: any) => {
                const phase = getPhaseFromStatus(proc.status);
                return (
                  <TouchableOpacity accessibilityRole="button"
                    key={proc.id}
                    style={s.approvalCard}
                    onPress={() => router.push(`/procedures/${proc.id}`)}
                    data-testid={`ic-pending-${proc.id}`}
                  >
                    <View style={s.approvalPhaseWrap}>
                      <Text style={s.approvalPhaseNum}>P{phase}</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.approvalPatient}>{proc.patient_name}</Text>
                      <Text style={s.approvalSub}>
                        {proc.student_name} - {proc.implant_procedure_type}
                      </Text>
                    </View>
                    <PulsingDoubleArrow
                      color={THEME.colors.warning}
                      size={14}
                      delayMs={120}
                    />
                    <View style={s.reviewChip}>
                      <Text style={s.reviewChipText}>Review</Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
              <SeeAllApprovals router={router} total={pendingApproval.length + pendingFollowups.length + pendingAugmentations.length} />
            </View>
          )}

        </>
      )}

      {/* Calendar sits right under the approvals on phones (tablet keeps it
          in the right column). */}
      {layoutMode === "mobile" && (
        <ProcedureCalendar
          procedures={procedures}
          selectedDate={selectedDate}
          setSelectedDate={setSelectedDate}
          router={router}
        />
      )}

      {/* Quick Actions - Mobile position */}
      {layoutMode === "mobile" && (
        <View style={s.section}>
          <View style={s.sectionHeader}>
            <Ionicons name="apps-outline" size={18} color={THEME.colors.textBody} />
            <Text accessibilityRole="header" style={s.sectionTitle}>Quick Actions</Text>
          </View>
          <View style={s.quickActions}>
            <TouchableOpacity accessibilityRole="button"
              style={s.quickBtn}
              onPress={() => router.push("/new-procedure")}
              testID="quick-new-case-btn"
              /* @ts-ignore */ data-testid="quick-new-case-btn"
            >
              <Ionicons name="add-circle-outline" size={24} color={THEME.colors.primary} />
              <Text style={s.quickBtnText}>New Case</Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button"
              style={s.quickBtn}
              onPress={() => router.push("/procedures")}
            >
              <Ionicons name="folder-open-outline" size={24} color={THEME.colors.success} />
              <Text style={s.quickBtnText}>All Cases</Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button"
              style={s.quickBtn}
              onPress={() => router.push("/user-management")}
            >
              <Ionicons name="people-outline" size={24} color={THEME.colors.warning} />
              <Text style={s.quickBtnText}>Users</Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button"
              style={s.quickBtn}
              onPress={() => router.push("/implant-selection")}
            >
              <Ionicons name="search-outline" size={24} color={THEME.colors.purple} />
              <Text style={s.quickBtnText}>Implants</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {layoutMode !== "tablet-right" && (
        <>
          {/* Insights — tap-to-open tiles replace the long performance
              lists and the Departments preview. */}
          <InsightsTiles router={router} stats={stats} variant="incharge" />

          {/* Phase Pipeline */}
          <View style={s.section}>
            <View style={s.sectionHeader}>
              <Ionicons name="git-branch-outline" size={18} color={THEME.colors.primaryDark} />
              <Text accessibilityRole="header" style={[s.sectionTitle, { color: THEME.colors.primaryDark }]}>
                Case Pipeline
              </Text>
            </View>
            <View style={s.pipelineCard}>
              {[
                {
                  label: "Phase 1",
                  count: pipeline.phase1 || 0,
                  color: THEME.colors.textMuted,
                  phase: "1",
                },
                {
                  label: "Phase 2",
                  count: pipeline.phase2 || 0,
                  color: THEME.colors.primary,
                  phase: "2",
                },
                {
                  label: "Phase 3",
                  count: pipeline.phase3 || 0,
                  color: THEME.colors.warning,
                  phase: "3",
                },
                {
                  label: "Phase 4",
                  count: pipeline.phase4 || 0,
                  color: THEME.colors.purple,
                  phase: "4",
                },
                {
                  label: "Complete",
                  count: pipeline.completed || 0,
                  color: THEME.colors.success,
                  phase: "completed",
                },
              ].map((item, idx) => (
                <TouchableOpacity accessibilityRole="button"
                  key={idx}
                  style={s.pipelineItem}
                  onPress={() =>
                    router.push(`/(tabs)/procedures?phase=${item.phase}`)
                  }
                  data-testid={`ic-pipeline-${item.phase}`}
                >
                  <View
                    style={[
                      s.pipelineBar,
                      {
                        backgroundColor: item.color,
                        height: Math.max(
                          8,
                          pipelineTotal > 0
                            ? (item.count / pipelineTotal) * 80
                            : 8,
                        ),
                      },
                    ]}
                  />
                  <Text style={s.pipelineCount}>{item.count}</Text>
                  <Text style={s.pipelineLabel}>{item.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          {/* Draft Cases */}
          {draftCases.length > 0 && (
            <View style={s.section} data-testid="ic-draft-cases-section">
              <View style={s.sectionHeader}>
                <Ionicons
                  name="document-text-outline"
                  size={18}
                  color={THEME.colors.textSecondary}
                />
                <Text accessibilityRole="header" style={s.sectionTitle}>Drafts ({draftCases.length})</Text>
              </View>
              {draftCases.slice(0, 5).map((proc: any) => (
                <View
                  key={proc.id}
                  style={s.draftCard}
                  data-testid={`ic-draft-card-${proc.id}`}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={s.draftPatient}>{proc.patient_name}</Text>
                    <Text style={s.draftSub}>
                      {proc.implant_procedure_type} - {proc.procedure_date}
                    </Text>
                  </View>
                  <TouchableOpacity accessibilityRole="button"
                    style={s.continueBtn}
                    onPress={() =>
                      router.push(`/(tabs)/new-procedure?draftId=${proc.id}`)
                    }
                    data-testid={`ic-draft-continue-btn-${proc.id}`}
                  >
                    <Ionicons name="play-circle" size={14} color={THEME.colors.textInverse} />
                    <Text style={s.continueBtnText}>Continue</Text>
                  </TouchableOpacity>
                </View>
              ))}
            </View>
          )}
        </>
      )}

      {/* Quick Actions - Tablet Right position */}
      {layoutMode === "tablet-right" && (
        <View style={s.section}>
          <View style={s.sectionHeader}>
            <Ionicons name="apps-outline" size={18} color={THEME.colors.textBody} />
            <Text accessibilityRole="header" style={s.sectionTitle}>Quick Actions</Text>
          </View>
          <View style={s.quickActions}>
            <TouchableOpacity accessibilityRole="button"
              style={s.quickBtn}
              onPress={() => router.push("/new-procedure")}
              testID="quick-new-case-btn"
              /* @ts-ignore */ data-testid="quick-new-case-btn"
            >
              <Ionicons name="add-circle-outline" size={24} color={THEME.colors.primary} />
              <Text style={s.quickBtnText}>New Case</Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button"
              style={s.quickBtn}
              onPress={() => router.push("/procedures")}
            >
              <Ionicons name="folder-open-outline" size={24} color={THEME.colors.success} />
              <Text style={s.quickBtnText}>All Cases</Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button"
              style={s.quickBtn}
              onPress={() => router.push("/user-management")}
            >
              <Ionicons name="people-outline" size={24} color={THEME.colors.warning} />
              <Text style={s.quickBtnText}>Users</Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button"
              style={s.quickBtn}
              onPress={() => router.push("/implant-selection")}
            >
              <Ionicons name="search-outline" size={24} color={THEME.colors.purple} />
              <Text style={s.quickBtnText}>Implants</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {layoutMode === "tablet-right" && (
        <ProcedureCalendar
          procedures={procedures}
          selectedDate={selectedDate}
          setSelectedDate={setSelectedDate}
          router={router}
        />
      )}

      {layoutMode !== "tablet-right" && (
        <RecentActivityWidget router={router} limit={5} />
      )}
    </>
  );
}

// ── Student Performance Section (interactive + Show More) ─────────────
// ── Leaderboard helpers (shared by Student + Supervisor sections) ────
type LbBadge = {
  kind: "top" | "hot" | "risk";
  label: string;
  color: string;
  bg: string;
  border: string;
  icon: string;
};
const TOP_BADGE: LbBadge = {
  kind: "top",
  label: "Top Performer",
  color: THEME.colors.gold,
  bg: THEME.colors.goldLight,
  border: THEME.colors.goldBorder,
  icon: "trophy",
};
const HOT_BADGE: LbBadge = {
  kind: "hot",
  label: "Hot Streak",
  color: THEME.colors.warning,
  bg: THEME.colors.dangerLight,
  border: THEME.colors.warningBorder,
  icon: "flame",
};
const RISK_BADGE: LbBadge = {
  kind: "risk",
  label: "Needs Attention",
  color: THEME.colors.brown,
  bg: THEME.colors.surfaceMuted,
  border: THEME.colors.warning,
  icon: "time-outline",
};

function pickLeaderboardBadges<T extends Record<string, any>>(
  rows: T[],
  primaryKey: string,
  hotKey: string,
  riskKey: string,
): { topId: string | null; hotId: string | null; riskId: string | null } {
  if (rows.length === 0) return { topId: null, hotId: null, riskId: null };
  const idOf = (r: T) =>
    r.student_id || r.supervisor_id || r.incharge_id || r._id || r.id;
  const top = [...rows].sort(
    (a, b) => (b[primaryKey] || 0) - (a[primaryKey] || 0),
  )[0];
  const hot = [...rows]
    .filter((r) => (r.total || 0) >= 3)
    .sort(
      (a, b) =>
        (b[hotKey] || 0) / Math.max(1, b.total) -
        (a[hotKey] || 0) / Math.max(1, a.total),
    )[0];
  const risk = [...rows].sort(
    (a, b) => (b[riskKey] || 0) - (a[riskKey] || 0),
  )[0];
  return {
    topId: top ? idOf(top) : null,
    hotId: hot && idOf(hot) !== (top && idOf(top)) ? idOf(hot) : null,
    riskId:
      risk &&
      (risk[riskKey] || 0) > 0 &&
      idOf(risk) !== (top && idOf(top)) &&
      idOf(risk) !== (hot && idOf(hot))
        ? idOf(risk)
        : null,
  };
}

function LeaderboardToggle({
  value,
  onChange,
  accent,
  testID,
}: {
  value: boolean;
  onChange: (v: boolean) => void;
  accent: string;
  testID: string;
}) {
  return (
    <TouchableOpacity accessibilityRole="button"
      style={[
        s.lbToggleBtn,
        value && { backgroundColor: accent, borderColor: accent },
      ]}
      onPress={() => onChange(!value)}
      data-testid={testID}
      activeOpacity={0.85}
    >
      <Ionicons
        name={value ? "trophy" : "trophy-outline"}
        size={12}
        color={value ? THEME.colors.textInverse : accent}
      />
      <Text style={[s.lbToggleText, { color: value ? THEME.colors.textInverse : accent }]}>
        {value ? "Leaderboard ON" : "Leaderboard"}
      </Text>
    </TouchableOpacity>
  );
}

function RankCircle({ idx, badge }: { idx: number; badge?: LbBadge | null }) {
  if (badge) {
    return (
      <View
        style={[
          s.perfRank,
          {
            backgroundColor: badge.bg,
            borderWidth: 1.5,
            borderColor: badge.border,
          },
        ]}
      >
        <Ionicons name={badge.icon as any} size={14} color={badge.color} />
      </View>
    );
  }
  return (
    <View style={s.perfRank}>
      <Text style={s.perfRankText}>#{idx + 1}</Text>
    </View>
  );
}

// ── Student Performance Section (interactive + Show More + Leaderboard) ───
const PERF_PREVIEW_COUNT = 3;

function StudentPerformanceSection({
  rows,
  router,
}: {
  rows: any[];
  router: any;
}) {
  const [leaderboard, setLeaderboard] = useState(false);
  // Student leaderboard: top by completed; hot by completed/total ratio; risk by active count
  const lb = useMemo(
    () => pickLeaderboardBadges(rows, "completed", "completed", "active"),
    [rows],
  );
  const sortedRows = useMemo(() => {
    if (!leaderboard) return rows;
    const ordered: any[] = [];
    const used = new Set<string>();
    const pickById = (id: string | null) => {
      if (!id) return null;
      const r = rows.find((x: any) => x.student_id === id);
      if (r && !used.has(id)) {
        used.add(id);
        ordered.push(r);
      }
      return r;
    };
    pickById(lb.topId);
    pickById(lb.hotId);
    pickById(lb.riskId);
    rows.forEach((r: any) => {
      if (!used.has(r.student_id)) {
        used.add(r.student_id);
        ordered.push(r);
      }
    });
    return ordered;
  }, [rows, leaderboard, lb]);
  const shown = sortedRows.slice(0, PERF_PREVIEW_COUNT);
  const remaining = Math.max(0, sortedRows.length - PERF_PREVIEW_COUNT);
  const hasMore = remaining > 0;
  return (
    <View style={s.section}>
      <View style={s.sectionHeader}>
        <Ionicons name="school-outline" size={18} color={THEME.colors.primary} />
        <Text accessibilityRole="header" style={[s.sectionTitle, { color: THEME.colors.primary }]}>
          {term("Student Performance")}
        </Text>
        <View style={{ flex: 1 }} />
        <LeaderboardToggle
          value={leaderboard}
          onChange={setLeaderboard}
          accent={THEME.colors.primary}
          testID="student-leaderboard-toggle"
        />
      </View>
      {leaderboard && <LeaderboardLegend />}
      {shown.map((st: any, idx: number) => {
        const sid = st.student_id;
        const onPress = sid
          ? () => router.push(`/admin/student/${sid}`)
          : undefined;
        const badge = leaderboard
          ? sid === lb.topId
            ? TOP_BADGE
            : sid === lb.hotId
              ? HOT_BADGE
              : sid === lb.riskId
                ? RISK_BADGE
                : null
          : null;
        return (
          <TouchableOpacity
            key={`perf-${idx}`}
            style={[
              s.perfCard,
              badge && { borderColor: badge.border, borderWidth: 1.5 },
            ]}
            activeOpacity={onPress ? 0.7 : 1}
            onPress={onPress}
            data-testid={`student-perf-${idx}`}
            accessibilityRole="button"
          >
            <RankCircle idx={idx} badge={badge} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.perfName} numberOfLines={1} ellipsizeMode="tail">
                {st.student_name}
              </Text>
              {resolveUserDepartments(st).length > 0 ? (
                <View
                  style={{
                    flexDirection: "row",
                    flexWrap: "wrap",
                    marginTop: 2,
                    marginBottom: 2,
                  }}
                >
                  {resolveUserDepartments(st).map(
                    (d: DepartmentItem, i: number) => {
                      const colors = getDepartmentBadgeColors(
                        d.department_color,
                      );
                      return (
                        <View
                          key={d.department_id || i}
                          style={[
                            s.perfDeptTag,
                            {
                              backgroundColor: colors.bg,
                              borderColor: colors.border,
                              borderWidth: 1,
                            },
                          ]}
                        >
                          <View
                            style={[
                              s.perfDeptDot,
                              { backgroundColor: colors.dot },
                            ]}
                          />
                          <Text
                            style={[s.perfDeptText, { color: colors.text }]}
                            numberOfLines={1}
                          >
                            {d.department_name}
                          </Text>
                        </View>
                      );
                    },
                  )}
                </View>
              ) : null}
              <View style={s.perfStats}>
                <View style={s.perfChip}>
                  <Text style={[s.perfChipText, { color: THEME.colors.primary }]}>
                    {st.total} total
                  </Text>
                </View>
                <View style={s.perfChip}>
                  <Text style={[s.perfChipText, { color: THEME.colors.success }]}>
                    {st.completed} done
                  </Text>
                </View>
                <View style={s.perfChip}>
                  <Text style={[s.perfChipText, { color: THEME.colors.warning }]}>
                    {st.active} active
                  </Text>
                </View>
                {typeof st.under_me === "number" && (
                  <View style={s.perfChip}>
                    <Text style={[s.perfChipText, { color: THEME.colors.purple }]}>
                      {st.under_me} under you
                    </Text>
                  </View>
                )}
              </View>
            </View>
            {onPress && (
              <Ionicons name="chevron-forward" size={18} color={THEME.colors.iconMuted} />
            )}
          </TouchableOpacity>
        );
      })}
      {hasMore && (
        <TouchableOpacity accessibilityRole="button"
          style={s.showMoreBtn}
          onPress={() => router.push("/admin/students-performance")}
          data-testid="student-perf-show-more"
        >
          <Ionicons name="chevron-down" size={14} color={THEME.colors.primary} />
          <Text style={s.showMoreText}>Show more ({remaining} more)</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

function LeaderboardLegend() {
  return (
    <View style={s.lbLegendRow} data-testid="leaderboard-legend">
      {[TOP_BADGE, HOT_BADGE, RISK_BADGE].map((b) => (
        <View
          key={b.kind}
          style={[
            s.lbLegendItem,
            { backgroundColor: b.bg, borderColor: b.border },
          ]}
        >
          <Ionicons name={b.icon as any} size={11} color={b.color} />
          <Text style={[s.lbLegendText, { color: b.color }]}>{b.label}</Text>
        </View>
      ))}
    </View>
  );
}

// ── Supervisor Performance Section (interactive + Show More + Leaderboard) ───
function SupervisorPerformanceSection({
  rows,
  router,
}: {
  rows: any[];
  router: any;
}) {
  const [leaderboard, setLeaderboard] = useState(false);
  // Supervisor leaderboard: top by approved; hot by approved/total ratio (efficient reviewer); risk by pending count (backlog)
  const lb = useMemo(
    () => pickLeaderboardBadges(rows, "approved", "approved", "pending"),
    [rows],
  );
  const sortedRows = useMemo(() => {
    if (!leaderboard) return rows;
    const ordered: any[] = [];
    const used = new Set<string>();
    const pickById = (id: string | null) => {
      if (!id) return null;
      const r = rows.find((x: any) => x.supervisor_id === id);
      if (r && !used.has(id)) {
        used.add(id);
        ordered.push(r);
      }
      return r;
    };
    pickById(lb.topId);
    pickById(lb.hotId);
    pickById(lb.riskId);
    rows.forEach((r: any) => {
      if (!used.has(r.supervisor_id)) {
        used.add(r.supervisor_id);
        ordered.push(r);
      }
    });
    return ordered;
  }, [rows, leaderboard, lb]);
  const shown = sortedRows.slice(0, PERF_PREVIEW_COUNT);
  const remaining = Math.max(0, sortedRows.length - PERF_PREVIEW_COUNT);
  const hasMore = remaining > 0;
  return (
    <View style={s.section}>
      <View style={s.sectionHeader}>
        <Ionicons name="ribbon-outline" size={18} color={THEME.colors.purple} />
        <Text accessibilityRole="header" style={[s.sectionTitle, { color: THEME.colors.purple }]}>
          {term("Supervisor Performance")}
        </Text>
        <View style={{ flex: 1 }} />
        <LeaderboardToggle
          value={leaderboard}
          onChange={setLeaderboard}
          accent={THEME.colors.purple}
          testID="supervisor-leaderboard-toggle"
        />
      </View>
      {leaderboard && rows.length > 0 && <LeaderboardLegend />}
      {rows.length === 0 && (
        <Text style={{ fontSize: 12, color: THEME.colors.textMuted, paddingVertical: 6 }} testID="supervisor-perf-empty">
          {term("No supervisors in this department yet.")}
        </Text>
      )}
      {shown.map((sp: any, idx: number) => {
        const sid = sp.supervisor_id;
        const onPress = sid
          ? () => router.push(`/admin/supervisor/${sid}`)
          : undefined;
        const decided = (sp.approved || 0) + (sp.rejected || 0);
        const approvalRate =
          decided > 0 ? Math.round(((sp.approved || 0) / decided) * 100) : null;
        const badge = leaderboard
          ? sid === lb.topId
            ? TOP_BADGE
            : sid === lb.hotId
              ? HOT_BADGE
              : sid === lb.riskId
                ? RISK_BADGE
                : null
          : null;
        return (
          <TouchableOpacity
            key={`sup-perf-${idx}`}
            style={[
              s.perfCard,
              badge && { borderColor: badge.border, borderWidth: 1.5 },
            ]}
            activeOpacity={onPress ? 0.7 : 1}
            onPress={onPress}
            data-testid={`supervisor-perf-${idx}`}
            accessibilityRole="button"
          >
            {badge ? (
              <RankCircle idx={idx} badge={badge} />
            ) : (
              <View style={[s.perfRank, { backgroundColor: THEME.colors.purpleLight }]}>
                <Text style={[s.perfRankText, { color: THEME.colors.purple }]}>
                  #{idx + 1}
                </Text>
              </View>
            )}
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.perfName} numberOfLines={1} ellipsizeMode="tail">
                {sp.supervisor_name}
              </Text>
              {resolveUserDepartments(sp).length > 0 ? (
                <View
                  style={{
                    flexDirection: "row",
                    flexWrap: "wrap",
                    marginTop: 2,
                    marginBottom: 2,
                  }}
                >
                  {resolveUserDepartments(sp).map(
                    (d: DepartmentItem, i: number) => {
                      const colors = getDepartmentBadgeColors(
                        d.department_color,
                      );
                      return (
                        <View
                          key={d.department_id || i}
                          style={[
                            s.perfDeptTag,
                            {
                              backgroundColor: colors.bg,
                              borderColor: colors.border,
                              borderWidth: 1,
                            },
                          ]}
                        >
                          <View
                            style={[
                              s.perfDeptDot,
                              { backgroundColor: colors.dot },
                            ]}
                          />
                          <Text
                            style={[s.perfDeptText, { color: colors.text }]}
                            numberOfLines={1}
                          >
                            {d.department_name}
                          </Text>
                        </View>
                      );
                    },
                  )}
                </View>
              ) : null}
              <View style={s.perfStats}>
                <View style={s.perfChip}>
                  <Text style={[s.perfChipText, { color: THEME.colors.primary }]}>
                    {sp.total} cases
                  </Text>
                </View>
                <View style={s.perfChip}>
                  <Text style={[s.perfChipText, { color: THEME.colors.success }]}>
                    {sp.approved} approved
                  </Text>
                </View>
                <View style={s.perfChip}>
                  <Text style={[s.perfChipText, { color: THEME.colors.warning }]}>
                    {sp.pending} pending
                  </Text>
                </View>
                {approvalRate !== null && (
                  <View style={s.perfChip}>
                    <Text style={[s.perfChipText, { color: THEME.colors.purple }]}>
                      {approvalRate}% approval
                    </Text>
                  </View>
                )}
              </View>
            </View>
            {onPress && (
              <Ionicons name="chevron-forward" size={18} color={THEME.colors.iconMuted} />
            )}
          </TouchableOpacity>
        );
      })}
      {hasMore && (
        <TouchableOpacity accessibilityRole="button"
          style={[
            s.showMoreBtn,
            { backgroundColor: THEME.colors.purpleLight, borderColor: THEME.colors.purpleBorder },
          ]}
          onPress={() => router.push("/admin/supervisors-performance")}
          data-testid="supervisor-perf-show-more"
        >
          <Ionicons name="chevron-down" size={14} color={THEME.colors.purple} />
          <Text style={[s.showMoreText, { color: THEME.colors.purple }]}>
            Show more ({remaining} more)
          </Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

// ── Implant In-Charge Performance Section (interactive + Show More + Leaderboard) ───
function InchargePerformanceSection({
  rows,
  router,
}: {
  rows: any[];
  router: any;
}) {
  const [leaderboard, setLeaderboard] = useState(false);
  // In-Charge leaderboard: top by completed; hot by completed/total ratio; risk by pending backlog.
  const lb = useMemo(
    () => pickLeaderboardBadges(rows, "completed", "completed", "pending"),
    [rows],
  );
  const sortedRows = useMemo(() => {
    if (!leaderboard) return rows;
    const ordered: any[] = [];
    const used = new Set<string>();
    const pickById = (id: string | null) => {
      if (!id) return null;
      const r = rows.find((x: any) => x.incharge_id === id);
      if (r && !used.has(id)) {
        used.add(id);
        ordered.push(r);
      }
      return r;
    };
    pickById(lb.topId);
    pickById(lb.hotId);
    pickById(lb.riskId);
    rows.forEach((r: any) => {
      if (!used.has(r.incharge_id)) {
        used.add(r.incharge_id);
        ordered.push(r);
      }
    });
    return ordered;
  }, [rows, leaderboard, lb]);
  const shown = sortedRows.slice(0, PERF_PREVIEW_COUNT);
  const remaining = Math.max(0, sortedRows.length - PERF_PREVIEW_COUNT);
  const hasMore = remaining > 0;
  return (
    <View style={s.section}>
      <View style={s.sectionHeader}>
        <Ionicons name="shield-checkmark-outline" size={18} color={THEME.colors.teal} />
        <Text accessibilityRole="header" style={[s.sectionTitle, { color: THEME.colors.teal }]}>
          {term("Implant In-Charge Performance")}
        </Text>
        <View style={{ flex: 1 }} />
        <LeaderboardToggle
          value={leaderboard}
          onChange={setLeaderboard}
          accent={THEME.colors.teal}
          testID="incharge-leaderboard-toggle"
        />
      </View>
      {leaderboard && <LeaderboardLegend />}
      {shown.map((ic: any, idx: number) => {
        const iid = ic.incharge_id;
        const onPress = iid
          ? () => router.push(`/admin/incharge/${iid}`)
          : undefined;
        const departments =
          ic.departments && ic.departments.length > 0
            ? ic.departments
            : ic.department_name
              ? [
                  {
                    department_id: ic.department_id,
                    department_name: ic.department_name,
                    department_color: ic.department_color,
                  },
                ]
              : [];
        const badge = leaderboard
          ? iid === lb.topId
            ? TOP_BADGE
            : iid === lb.hotId
              ? HOT_BADGE
              : iid === lb.riskId
                ? RISK_BADGE
                : null
          : null;
        return (
          <TouchableOpacity
            key={`incharge-perf-${idx}`}
            style={[
              s.perfCard,
              badge && { borderColor: badge.border, borderWidth: 1.5 },
            ]}
            activeOpacity={onPress ? 0.7 : 1}
            onPress={onPress}
            data-testid={`incharge-perf-${idx}`}
            accessibilityRole="button"
          >
            {badge ? (
              <RankCircle idx={idx} badge={badge} />
            ) : (
              <View style={[s.perfRank, { backgroundColor: THEME.colors.tealLight }]}>
                <Text style={[s.perfRankText, { color: THEME.colors.teal }]}>
                  #{idx + 1}
                </Text>
              </View>
            )}
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.perfName} numberOfLines={1} ellipsizeMode="tail">
                {ic.incharge_name}
              </Text>
              {departments.length > 0 && (
                <View
                  style={{
                    flexDirection: "row",
                    flexWrap: "wrap",
                    marginTop: 3,
                    marginBottom: 2,
                  }}
                >
                  {departments.map((d: any, dIdx: number) => {
                    const colors = getDepartmentBadgeColors(d.department_color);
                    return (
                      <View
                        key={d.department_id || dIdx}
                        style={[
                          s.perfDeptTag,
                          {
                            backgroundColor: colors.bg,
                            borderColor: colors.border,
                            borderWidth: 1,
                          },
                        ]}
                      >
                        <View
                          style={[
                            s.perfDeptDot,
                            { backgroundColor: colors.dot },
                          ]}
                        />
                        <Text
                          style={[s.perfDeptText, { color: colors.text }]}
                          numberOfLines={1}
                        >
                          {d.department_name}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              )}
              <View style={s.perfStats}>
                {/* Total = actual cases in their department/unit;
                    Supervised = cases they're named on (In-Charge/supervisor). */}
                <View style={s.perfChip}>
                  <Text style={[s.perfChipText, { color: THEME.colors.primary }]}>
                    {ic.total} total
                  </Text>
                </View>
                <View style={s.perfChip}>
                  <Text style={[s.perfChipText, { color: THEME.colors.purple }]}>
                    {ic.supervised ?? 0} supervised
                  </Text>
                </View>
                <View style={s.perfChip}>
                  <Text style={[s.perfChipText, { color: THEME.colors.success }]}>
                    {ic.completed} completed
                  </Text>
                </View>
                <View style={s.perfChip}>
                  <Text style={[s.perfChipText, { color: THEME.colors.warning }]}>
                    {ic.pending} pending
                  </Text>
                </View>
                <View style={s.perfChip}>
                  <Text style={[s.perfChipText, { color: THEME.colors.teal }]}>
                    {ic.students_count}{term(" student")}
                    {ic.students_count === 1 ? "" : "s"}
                  </Text>
                </View>
              </View>
            </View>
            {onPress && (
              <Ionicons name="chevron-forward" size={18} color={THEME.colors.iconMuted} />
            )}
          </TouchableOpacity>
        );
      })}
      {hasMore && (
        <TouchableOpacity accessibilityRole="button"
          style={[
            s.showMoreBtn,
            { backgroundColor: THEME.colors.tealLight, borderColor: THEME.colors.tealBorder },
          ]}
          onPress={() => router.push("/admin/incharges-performance")}
          data-testid="incharge-perf-show-more"
        >
          <Ionicons name="chevron-down" size={14} color={THEME.colors.teal} />
          <Text style={[s.showMoreText, { color: THEME.colors.teal }]}>
            Show more ({remaining} more)
          </Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

// ── Stat Card Component ───────────────────────────────────
function StatCard({
  label,
  value,
  color,
  icon,
  onPress,
}: {
  label: string;
  value: number | string;
  color: string;
  icon: string;
  onPress?: () => void;
}) {
  return (
    <TouchableOpacity accessibilityRole="button"
      style={[s.statCard, { backgroundColor: color }]}
      onPress={onPress}
      activeOpacity={onPress ? 0.7 : 1}
      data-testid={`stat-${label.toLowerCase().replace(/\s/g, "-")}`}
    >
      <Ionicons name={icon as any} size={18} color="rgba(255,255,255,0.7)" />
      <Text style={s.statNumber}>{value}</Text>
      <Text style={s.statLabel}>{label}</Text>
    </TouchableOpacity>
  );
}

// ── Main Dashboard ────────────────────────────────────────

export default function DashboardScreen() {
  const { width } = useWindowDimensions();
  const isTablet = width >= 768;
  const [procedures, setProcedures] = useState<any[]>([]);
  const [stats, setStats] = useState<any>({
    total: 0,
    pending: 0,
    approved: 0,
    rejected: 0,
    completed: 0,
    pipeline: {},
  });
  const [selectedDate, setSelectedDate] = useState(
    format(new Date(), "yyyy-MM-dd"),
  );
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [subBanner, setSubBanner] = useState<{
    status: string;
    daysLeft: number | null;
  } | null>(null);
  const { user } = useAuth();
  const router = useRouter();

  const [loadError, setLoadError] = useState<string | null>(null);
  useFocusEffect(
    useCallback(() => {
      loadData();
      // user is null for a moment when Home is opened from a direct link
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [user?.id]),
  );

  const loadData = async () => {
    if (!user) return;
    try {
      const [proceduresRes, statsRes] = await Promise.all([
        api.get("/procedures"),
        api.get("/dashboard/stats"),
      ]);
      setProcedures(proceduresRes.data);
      setStats(statsRes.data);
      setLoadError(null);
    } catch (error: any) {
      setLoadError(loadErrorText(error));
      if (error?.response?.status !== 401 && error?.response?.status !== 403) {
        console.error("Failed to load dashboard:", error);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
    // super_admin has no org_id — this route 400s for them, so skip.
    if (user?.org_id) {
      try {
        const subRes = await api.get("/organizations/me/subscription");
        const status = subRes.data?.status;
        const trialEndsAt = subRes.data?.trial_ends_at;
        if (status === "expired") {
          setSubBanner({ status: "expired", daysLeft: null });
        } else if (status === "trial" && trialEndsAt) {
          const daysLeft = Math.max(
            0,
            Math.ceil(
              (new Date(trialEndsAt).getTime() - Date.now()) / 86400000,
            ),
          );
          // iOS: no trial countdown (App Store 3.1.1 — see utils/storePolicy).
          setSubBanner(daysLeft <= 3 && !HIDE_COMMERCE ? { status: "trial", daysLeft } : null);
        } else {
          setSubBanner(null);
        }
      } catch {
        // best-effort — dashboard works fine without this
      }
    }
  };

  if (loading) {
    return (
      <View style={s.loading}>
        <ActivityIndicator size="large" color={THEME.colors.primary} />
      </View>
    );
  }
  if (loadError && procedures.length === 0) {
    return (
      <View style={s.loading}>
        <ErrorState message={loadError} onRetry={() => { setLoading(true); loadData(); }} />
      </View>
    );
  }
  const role = user?.role;
  const isStudent = role === "student";
  const isSupervisor = role === "supervisor";
  const isInCharge =
    role === "implant_incharge" ||
    role === "administrator" ||
    role === "super_admin";
  const isNurse = role === "nurse";

  return (
    <View style={s.container}>
      {subBanner && (
        <TouchableOpacity accessibilityRole="button"
          style={[
            s.subBanner,
            subBanner.status === "expired"
              ? s.subBannerExpired
              : s.subBannerLow,
          ]}
          onPress={() => { if (!HIDE_COMMERCE) router.push("/subscription" as any); }}
          disabled={HIDE_COMMERCE}
          data-testid="subscription-status-banner"
        >
          <Ionicons name="alert-circle" size={16} color={THEME.colors.textInverse} />
          <Text style={s.subBannerText}>
            {subBanner.status === "expired"
              ? HIDE_COMMERCE
                ? "Your organization's access is inactive — new users can't be added. Please contact your Implanr account manager."
                : "Your organization's free trial has expired — contact your platform admin to renew."
              : `Free trial ends in ${subBanner.daysLeft} day${subBanner.daysLeft === 1 ? "" : "s"} — tap for details.`}
          </Text>
          {!HIDE_COMMERCE && <Ionicons name="chevron-forward" size={16} color={THEME.colors.textInverse} />}
        </TouchableOpacity>
      )}
      <ScrollView
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              loadData();
            }}
          />
        }
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: TAB_BAR_CLEARANCE }}
      >
        <Header user={user} router={router} />

        {isTablet ? (
          <View style={s.tabletMainContainer}>
            <View style={s.tabletLeftColumn}>
              {isNurse && (
                <>
                  <NurseTodayPanel router={router} />
                  <PatientConsentSection router={router} />
                  <ScheduledCasesSection router={router} />
                </>
              )}
              {isStudent && (
                <StudentDashboard
                  stats={stats}
                  procedures={procedures}
                  selectedDate={selectedDate}
                  setSelectedDate={setSelectedDate}
                  router={router}
                  layoutMode="tablet-left"
                />
              )}
              {isSupervisor && (
                <SupervisorDashboard
                  stats={stats}
                  procedures={procedures}
                  selectedDate={selectedDate}
                  setSelectedDate={setSelectedDate}
                  router={router}
                  userId={user?.id}
                  layoutMode="tablet-left"
                />
              )}
              {isInCharge && (
                <InChargeDashboard
                  stats={stats}
                  procedures={procedures}
                  selectedDate={selectedDate}
                  setSelectedDate={setSelectedDate}
                  router={router}
                  layoutMode="tablet-left"
                />
              )}
              {!isStudent && !isSupervisor && !isInCharge && !isNurse && (
                <StudentDashboard
                  stats={stats}
                  procedures={procedures}
                  selectedDate={selectedDate}
                  setSelectedDate={setSelectedDate}
                  router={router}
                  layoutMode="tablet-left"
                />
              )}
            </View>

            <View style={s.tabletRightColumn}>
              {isNurse && <NurseHomeCalendar router={router} />}
              {isStudent && (
                <StudentDashboard
                  stats={stats}
                  procedures={procedures}
                  selectedDate={selectedDate}
                  setSelectedDate={setSelectedDate}
                  router={router}
                  layoutMode="tablet-right"
                />
              )}
              {isSupervisor && (
                <SupervisorDashboard
                  stats={stats}
                  procedures={procedures}
                  selectedDate={selectedDate}
                  setSelectedDate={setSelectedDate}
                  router={router}
                  userId={user?.id}
                  layoutMode="tablet-right"
                />
              )}
              {isInCharge && (
                <InChargeDashboard
                  stats={stats}
                  procedures={procedures}
                  selectedDate={selectedDate}
                  setSelectedDate={setSelectedDate}
                  router={router}
                  layoutMode="tablet-right"
                />
              )}
              {!isStudent && !isSupervisor && !isInCharge && !isNurse && (
                <StudentDashboard
                  stats={stats}
                  procedures={procedures}
                  selectedDate={selectedDate}
                  setSelectedDate={setSelectedDate}
                  router={router}
                  layoutMode="tablet-right"
                />
              )}
              {!isNurse && (
                <View style={s.section} data-testid="home-survival-analytics">
                  <TouchableOpacity accessibilityRole="button"
                    style={s.analyticsCard}
                    onPress={() => router.push("/admin/survival-analytics")}
                    data-testid="home-survival-analytics-btn"
                    testID="home-survival-analytics-btn"
                  >
                    <View style={s.analyticsIcon}>
                      <Ionicons
                        name="analytics-outline"
                        size={22}
                        color={THEME.colors.primaryDark}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.analyticsTitle}>
                        Implant Survival Analytics
                      </Text>
                      <Text style={s.analyticsSub}>
                        {isStudent
                          ? "View survival outcomes across your cases"
                          : "Institutional survival, failure & procedure-type outcomes"}
                      </Text>
                    </View>
                    <Ionicons
                      name="chevron-forward"
                      size={18}
                      color={THEME.colors.textSecondary}
                    />
                  </TouchableOpacity>
                </View>
              )}
              {!isNurse && <SmartTipBanner />}
            </View>
          </View>
        ) : (
          <>
            {/* UI/UX plan item 10: the day's chair list comes first for nurses */}
            {isNurse && <NurseTodayPanel router={router} />}
            {isNurse && <NurseHomeCalendar router={router} />}
            {isNurse && <PatientConsentSection router={router} />}
            {isNurse && <ScheduledCasesSection router={router} />}

            {isStudent && (
              <>
                <StudentDashboard
                  stats={stats}
                  procedures={procedures}
                  selectedDate={selectedDate}
                  setSelectedDate={setSelectedDate}
                  router={router}
                  userId={user?.id || (user as any)?._id}
                />
                {/* iter-Jun-2026: cases the PG student is assisting in the next 7 days */}
                <AssistingTodayStrip />
              </>
            )}
            {isSupervisor && (
              <SupervisorDashboard
                stats={stats}
                procedures={procedures}
                selectedDate={selectedDate}
                setSelectedDate={setSelectedDate}
                router={router}
                userId={user?.id}
              />
            )}
            {isInCharge && (
              <InChargeDashboard
                stats={stats}
                procedures={procedures}
                selectedDate={selectedDate}
                setSelectedDate={setSelectedDate}
                router={router}
              />
            )}
            {!isStudent && !isSupervisor && !isInCharge && !isNurse && (
              <StudentDashboard
                stats={stats}
                procedures={procedures}
                selectedDate={selectedDate}
                setSelectedDate={setSelectedDate}
                router={router}
              />
            )}

            {!isNurse && <SmartTipBanner />}
          </>
        )}

        <View style={{ height: 24 }} />
      </ScrollView>
      {/* iter-242: floating "Ask Implanr AI" personal assistant — available to every role. */}
      <AskImplanrAIFab />
    </View>
  );
}

// ── Styles ────────────────────────────────────────────────
const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.colors.background },
  subBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  subBannerExpired: { backgroundColor: THEME.colors.danger },
  subBannerLow: { backgroundColor: THEME.colors.warning },
  subBannerText: { flex: 1, color: THEME.colors.textInverse, fontSize: 12.5, fontWeight: "700" },
  tabletMainContainer: {
    flexDirection: "row",
    paddingHorizontal: 16,
    gap: 20,
    width: "100%",
  },
  tabletLeftColumn: { flex: 1.6 },
  tabletRightColumn: { flex: 1, maxWidth: 420 },
  loading: { flex: 1, justifyContent: "center", alignItems: "center" },

  // Header
  headerCard: {
    flexDirection: "column",
    alignItems: "stretch",
    backgroundColor: THEME.colors.surface,
    borderRadius: 20,
    marginHorizontal: 16,
    marginTop: 16,
    padding: 20,
    shadowColor: THEME.colors.surfaceDark,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.05,
    shadowRadius: 16,
    elevation: 4,
    borderWidth: 1,
    borderColor: THEME.colors.borderLight,
  },
  welcomeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 6,
  },
  welcomeIconContainer: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: THEME.colors.primaryLight,
    justifyContent: "center",
    alignItems: "center",
  },
  greeting: { fontSize: 13, color: THEME.colors.textMuted, fontWeight: "600" },
  userName: {
    fontSize: 24,
    fontWeight: "800",
    color: THEME.colors.text,
    letterSpacing: -0.5,
  },
  decorLine: {
    width: 36,
    height: 3,
    borderRadius: 2,
    marginTop: 8,
    marginBottom: 14,
  },
  orgContainer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 14,
  },
  orgIconContainer: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: THEME.colors.primaryLight,
    justifyContent: "center",
    alignItems: "center",
  },
  orgName: {
    fontSize: 14,
    color: THEME.colors.primaryDark,
    fontWeight: "700",
    flex: 1,
    lineHeight: 18,
  },
  roleBadgeCard: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    borderWidth: 1,
    borderRadius: 20,
    paddingVertical: 3,
    paddingHorizontal: 10,
    paddingLeft: 3,
    marginRight: 6,
    marginBottom: 6,
    gap: 6,
  },
  roleBadgeIconCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    justifyContent: "center",
    alignItems: "center",
  },
  roleBadgeCardText: { fontSize: 11, fontWeight: "800", letterSpacing: 0.5 },
  avatarWrapper: { position: "relative" },
  avatarRing: {
    width: 86,
    height: 86,
    borderRadius: 43,
    borderWidth: 2,
    padding: 4,
    justifyContent: "center",
    alignItems: "center",
  },
  avatarImage: { width: 74, height: 74, borderRadius: 37 },
  avatarFallbackContainer: {
    width: 74,
    height: 74,
    borderRadius: 37,
    justifyContent: "center",
    alignItems: "center",
  },
  avatarInitialsText: { color: THEME.colors.textInverse, fontSize: 26, fontWeight: "800" },
  avatarOverlayBadge: {
    position: "absolute",
    bottom: 2,
    right: 2,
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: THEME.colors.surface,
    justifyContent: "center",
    alignItems: "center",
  },

  // Stats Row
  statsRow: {
    flexDirection: "row",
    paddingHorizontal: 16,
    paddingTop: 16,
    gap: 10,
  },
  statCard: {
    flex: 1,
    borderRadius: 14,
    padding: 12,
    alignItems: "center",
    gap: 4,
  },
  statNumber: { fontSize: 22, fontWeight: "800", color: THEME.colors.textInverse },
  statLabel: {
    fontSize: 12,
    color: "rgba(255,255,255,0.85)",
    fontWeight: "600",
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },

  // Sections
  section: { paddingHorizontal: 16, marginTop: 20 },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 12,
  },
  sectionTitle: { fontSize: 16, fontWeight: "700", color: THEME.colors.textBody },
  // Home insights tiles (2 per row)
  tileGrid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 10 },
  tile: {
    width: "48.5%", backgroundColor: THEME.colors.surface, borderRadius: 14, padding: 12,
    borderWidth: 1, borderColor: THEME.colors.border,
    shadowColor: THEME.colors.surfaceDark, shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.04, shadowRadius: 3, elevation: 1,
  },
  tileTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 8 },
  tileIcon: { width: 34, height: 34, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  tileFigure: { fontSize: 20, fontWeight: "800" },
  tileTitle: { fontSize: 13, fontWeight: "700", color: THEME.colors.text },
  tileSub: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 2 },

  // Calendar
  calendarCard: {
    marginHorizontal: 16,
    marginTop: 20,
    borderRadius: 14,
    backgroundColor: THEME.colors.surface,
    overflow: "hidden",
    shadowColor: THEME.colors.black,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 3,
  },

  // Empty state
  emptyCard: {
    backgroundColor: THEME.colors.surface,
    borderRadius: 14,
    padding: 28,
    alignItems: "center",
    gap: 8,
  },
  // Org-wide booked-slot info shown under the calendar for the selected date
  slotInfoCard: {
    backgroundColor: THEME.colors.surfaceSubtle,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: THEME.colors.warningBorder,
    padding: 12,
    marginBottom: 10,
    gap: 6,
  },
  slotInfoHeader: {
    fontSize: 12,
    fontWeight: "700",
    color: THEME.colors.warning,
    marginBottom: 2,
    textTransform: "uppercase",
    letterSpacing: 0.3,
  },
  slotInfoRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  slotDot: { width: 10, height: 10, borderRadius: 5 },
  slotInfoText: { flex: 1, fontSize: 13, color: THEME.colors.textBody },
  emptyText: { fontSize: 13, color: THEME.colors.textMuted },

  // Procedure cards
  procCard: {
    backgroundColor: THEME.colors.surface,
    borderRadius: 12,
    padding: 14,
    marginBottom: 10,
    shadowColor: THEME.colors.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  procCardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  procPatient: { fontSize: 16, fontWeight: "600", color: THEME.colors.text, flex: 1 },
  procDetail: { fontSize: 12, color: THEME.colors.textMuted },
  statusChip: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  statusChipText: { fontSize: 11, color: THEME.colors.textInverse, fontWeight: "700" },

  // Action Needed (Student)
  actionCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: THEME.colors.surface,
    borderRadius: 12,
    padding: 14,
    marginBottom: 8,
    gap: 12,
    shadowColor: THEME.colors.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
  },
  actionIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 12,
    justifyContent: "center",
    alignItems: "center",
  },
  actionPatient: { fontSize: 15, fontWeight: "600", color: THEME.colors.text },
  actionLabel: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 2 },

  // Drafts (Student)
  draftCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: THEME.colors.surface,
    borderRadius: 12,
    padding: 14,
    marginBottom: 8,
    borderLeftWidth: 3,
    borderLeftColor: THEME.colors.textMuted,
    shadowColor: THEME.colors.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
  },
  draftPatient: { fontSize: 15, fontWeight: "600", color: THEME.colors.text },
  draftSub: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 2 },
  sendBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: THEME.colors.success,
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
    gap: 5,
  },
  sendBtnText: { color: THEME.colors.textInverse, fontSize: 12, fontWeight: "600" },
  continueBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: THEME.colors.primary,
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
    gap: 5,
  },
  continueBtnText: { color: THEME.colors.textInverse, fontSize: 12, fontWeight: "600" },

  // Remarks (Student)
  remarkCard: {
    backgroundColor: THEME.colors.surface,
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
    borderLeftWidth: 3,
    borderLeftColor: THEME.colors.purple,
    shadowColor: THEME.colors.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
  },
  remarkPhase: { fontSize: 12, fontWeight: "600", color: THEME.colors.purple },
  remarkPatient: { fontSize: 12, color: THEME.colors.textMuted },
  remarkText: {
    fontSize: 13,
    color: THEME.colors.textBody,
    fontStyle: "italic",
    lineHeight: 18,
  },

  // Approval Queue (Supervisor/InCharge)
  approvalCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: THEME.colors.surface,
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
    gap: 12,
    shadowColor: THEME.colors.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
  },
  approvalPhaseWrap: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: THEME.colors.primaryLight,
    justifyContent: "center",
    alignItems: "center",
  },
  approvalPhaseNum: { fontSize: 16, fontWeight: "800", color: THEME.colors.primaryDark },
  approvalPatient: { fontSize: 15, fontWeight: "600", color: THEME.colors.text },
  approvalSub: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 2 },
  reviewChip: {
    backgroundColor: THEME.colors.warning,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  reviewChipText: { fontSize: 11, fontWeight: "700", color: THEME.colors.textInverse },

  // Pipeline (InCharge)
  pipelineCard: {
    flexDirection: "row",
    backgroundColor: THEME.colors.surface,
    borderRadius: 14,
    padding: 16,
    justifyContent: "space-around",
    alignItems: "flex-end",
    shadowColor: THEME.colors.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 6,
    elevation: 2,
  },
  pipelineItem: { alignItems: "center", gap: 4, flex: 1 },
  pipelineBar: { width: 28, borderRadius: 6, minHeight: 8 },
  pipelineCount: { fontSize: 16, fontWeight: "800", color: THEME.colors.text },
  pipelineLabel: {
    fontSize: 12,
    fontWeight: "600",
    color: THEME.colors.textMuted,
    textTransform: "uppercase",
  },

  // Performance (InCharge)
  perfCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: THEME.colors.surface,
    borderRadius: 14,
    paddingVertical: 9,
    paddingHorizontal: 10,
    paddingRight: 8,
    marginBottom: 8,
    gap: 10,
    borderWidth: 1,
    borderColor: THEME.colors.border,
    shadowColor: THEME.colors.surfaceDark,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
  },
  perfRank: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: THEME.colors.goldLight,
    justifyContent: "center",
    alignItems: "center",
  },
  perfRankText: { fontSize: 12, fontWeight: "800", color: THEME.colors.gold },
  perfName: {
    fontSize: 14,
    fontWeight: "700",
    color: THEME.colors.text,
    marginBottom: 1,
  },
  perfDeptTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 1.5,
    borderRadius: 12,
    alignSelf: "flex-start",
    marginRight: 4,
    marginBottom: 2,
    maxWidth: "100%",
  },
  perfDeptText: { fontSize: 12, fontWeight: "700" },
  perfDeptDot: { width: 6.5, height: 6.5, borderRadius: 3.5 },
  perfStats: { flexDirection: "row", flexWrap: "wrap", marginTop: 2 },
  perfChip: {
    backgroundColor: THEME.colors.background,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    marginRight: 4,
    marginBottom: 2,
  },
  perfChipText: { fontSize: 11, fontWeight: "700" },

  // Show more / less button used by Student Performance + Recent Activity
  showMoreBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 10,
    marginTop: 4,
    borderRadius: 10,
    backgroundColor: THEME.colors.primaryLight,
    borderWidth: 1,
    borderColor: THEME.colors.primaryBorder,
  },
  showMoreText: {
    fontSize: 12,
    fontWeight: "700",
    color: THEME.colors.primary,
    letterSpacing: 0.2,
  },

  // Leaderboard mode — toggle, badge pills, legend
  lbToggleBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: THEME.colors.borderStrong,
    backgroundColor: THEME.colors.surface,
  },
  lbToggleText: { fontSize: 12, fontWeight: "800", letterSpacing: 0.3 },
  lbBadgePill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  lbBadgeText: {
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  lbLegendRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginBottom: 8,
  },
  lbLegendItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  lbLegendText: { fontSize: 12, fontWeight: "700", letterSpacing: 0.2 },

  // Quick Actions (InCharge)
  quickActions: { flexDirection: "row", gap: 10 },
  quickBtn: {
    flex: 1,
    backgroundColor: THEME.colors.surface,
    borderRadius: 14,
    padding: 14,
    alignItems: "center",
    gap: 8,
    shadowColor: THEME.colors.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  quickBtnText: { fontSize: 12, fontWeight: "600", color: THEME.colors.textBody },
  analyticsCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: THEME.colors.surface,
    borderRadius: 14,
    padding: 14,
    borderLeftWidth: 4,
    borderLeftColor: THEME.colors.primary,
    shadowColor: THEME.colors.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 4,
    elevation: 2,
  },
  analyticsIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: THEME.colors.primaryLight,
    alignItems: "center",
    justifyContent: "center",
  },
  analyticsTitle: {
    fontSize: 14,
    fontWeight: "800",
    color: THEME.colors.primaryDark,
    letterSpacing: 0.2,
  },
  analyticsSub: { fontSize: 12, color: THEME.colors.textSecondary, marginTop: 3 },
});
