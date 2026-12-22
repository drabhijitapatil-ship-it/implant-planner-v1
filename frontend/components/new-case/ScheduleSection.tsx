/**
 * New Case: Date, time slot and assistant.
 */
import { THEME } from '@/constants/theme';
import React from 'react';
import { View, Text, Modal, Pressable, TextInput, StyleSheet } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import Svg, { Line, Circle } from 'react-native-svg';
import AssistantPicker from '../AssistantPicker';
import { PROCEDURE_TIME_SLOTS } from '../../constants/checklist';
import { notify } from '../../utils/toast';
import ToastHost from '../ToastHost';
import { CalendarPicker } from './controls';
import { formatTimeLabelLocal } from './helpers';
import type { NewCase } from './types';

export default function ScheduleSection({ c }: { c: NewCase }) {
  const {
    activeInput, bookedSlots, daySlots, formData, openHour, openMeridiem, openMinute,
    openWindowHours, schedMode, seatsPerSlot, setActiveInput, setOpenHour, setOpenMeridiem,
    setOpenMinute, setShowDialMode, setShowOpenTimePicker, setTempHour, setTempMeridiem,
    setTempMinute, showDialMode, showOpenTimePicker, slotCounts, styles, tempHour, tempMeridiem,
    tempMinute, updateForm,
  } = c;

  return (
    <>
            {/* ─── Schedule ─── */}
            <View style={styles.section}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>Schedule</Text>
              <CalendarPicker
                label="Procedure Date"
                value={formData.procedure_date}
                onChange={(date) => {
                  updateForm("procedure_date", date);
                  updateForm("procedure_time", ""); // reset time when date changes
                }}
                required
              />
              {formData.procedure_date &&
                schedMode === "default" &&
                (() => {
                  const d = new Date(formData.procedure_date + "T00:00:00");
                  const dayOfWeek = d.getDay(); // 0=Sun
                  if (dayOfWeek === 0) {
                    return (
                      <View
                        style={[
                          styles.riskBadge,
                          { backgroundColor: THEME.colors.warningLight },
                        ]}
                      >
                        <Text
                          style={{
                            color: THEME.colors.warning,
                            fontWeight: "600",
                            fontSize: 13,
                          }}
                        >
                          No procedure slots available on Sundays
                        </Text>
                      </View>
                    );
                  }
                  const dayNames = [
                    "Sun",
                    "Mon",
                    "Tue",
                    "Wed",
                    "Thu",
                    "Fri",
                    "Sat",
                  ];
                  const dayName = dayNames[dayOfWeek];
                  const availableSlots = PROCEDURE_TIME_SLOTS.filter((s) =>
                    s.days.includes(dayName),
                  );
                  return (
                    <View style={styles.fieldContainer}>
                      <Text style={styles.label}>
                        Time Slot <Text style={{ color: THEME.colors.danger }}>*</Text>
                      </Text>
                      <View style={styles.chipRow}>
                        {availableSlots.map((slot) => {
                          const booked = bookedSlots[slot.value];
                          const isBooked = !!booked;
                          const isSelected =
                            formData.procedure_time === slot.value;
                          return (
                            <View key={slot.value}>
                              <TouchableOpacity accessibilityRole="button"
                                style={[
                                  styles.chip,
                                  isSelected && styles.chipActive,
                                  isBooked && styles.chipBooked,
                                ]}
                                onPress={() =>
                                  !isBooked &&
                                  updateForm("procedure_time", slot.value)
                                }
                                disabled={isBooked}
                                data-testid={`slot-${slot.value}`}
                              >
                                <Text
                                  style={[
                                    styles.chipText,
                                    isSelected && styles.chipTextActive,
                                    isBooked && styles.chipBookedText,
                                  ]}
                                >
                                  {slot.label}
                                </Text>
                                {isBooked && (
                                  <Ionicons
                                    name="lock-closed"
                                    size={12}
                                    color={THEME.colors.textMuted}
                                    style={{ marginLeft: 4 }}
                                  />
                                )}
                              </TouchableOpacity>
                              {(() => {
                                const n = slotCounts[slot.value] || 0;
                                if (isBooked)
                                  return (
                                    <Text style={styles.bookedInfo} numberOfLines={1}>
                                      {seatsPerSlot > 1 ? `Full · ${seatsPerSlot}/${seatsPerSlot} seats` : `${booked.patient_name} (${booked.scheduled_by})`}
                                    </Text>
                                  );
                                if (seatsPerSlot > 1 && n > 0)
                                  return (
                                    <Text style={styles.bookedInfo} numberOfLines={1}>
                                      {n}/{seatsPerSlot} seats booked
                                    </Text>
                                  );
                                return null;
                              })()}
                            </View>
                          );
                        })}
                      </View>
                    </View>
                  );
                })()}

              {/* Custom mode — org-defined named slots for this weekday. */}
              {formData.procedure_date &&
                schedMode === "custom" &&
                (daySlots.length === 0 ? (
                  <View
                    style={[styles.riskBadge, { backgroundColor: THEME.colors.warningLight }]}
                  >
                    <Text
                      style={{
                        color: THEME.colors.warning,
                        fontWeight: "600",
                        fontSize: 13,
                      }}
                    >
                      No procedure slots are configured for this day.
                    </Text>
                  </View>
                ) : (
                  <View style={styles.fieldContainer}>
                    <Text style={styles.label}>
                      Time Slot <Text style={{ color: THEME.colors.danger }}>*</Text>
                    </Text>
                    <View style={styles.chipRow}>
                      {daySlots.map((slot) => {
                        const booked = bookedSlots[slot.time];
                        const isBooked = !!booked;
                        const isSelected =
                          formData.procedure_time === slot.time;
                        return (
                          <View key={slot.time}>
                            <TouchableOpacity accessibilityRole="button"
                              style={[
                                styles.chip,
                                isSelected && styles.chipActive,
                                isBooked && styles.chipBooked,
                              ]}
                              onPress={() =>
                                !isBooked &&
                                updateForm("procedure_time", slot.time)
                              }
                              disabled={isBooked}
                              data-testid={`slot-${slot.time}`}
                            >
                              <Text
                                style={[
                                  styles.chipText,
                                  isSelected && styles.chipTextActive,
                                  isBooked && styles.chipBookedText,
                                ]}
                              >
                                {slot.label}
                              </Text>
                              {/* Custom slots carry a label + start time; show the time too. */}
                              {slot.label !== slot.time && (
                                <Text
                                  style={[
                                    styles.chipText,
                                    { fontSize: 12, marginTop: 1, opacity: 0.8, textAlign: "center" },
                                    isSelected && styles.chipTextActive,
                                    isBooked && styles.chipBookedText,
                                  ]}
                                >
                                  {(() => {
                                    const [h, m] = slot.time.split(":").map(Number);
                                    if (isNaN(h)) return slot.time;
                                    return `${h % 12 || 12}:${String(m || 0).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
                                  })()}
                                </Text>
                              )}
                              {isBooked && (
                                <Ionicons
                                  name="lock-closed"
                                  size={12}
                                  color={THEME.colors.textMuted}
                                  style={{ marginLeft: 4 }}
                                />
                              )}
                            </TouchableOpacity>
                            {(() => {
                              const n = slotCounts[slot.time] || 0;
                              if (isBooked)
                                return (
                                  <Text style={styles.bookedInfo} numberOfLines={1}>
                                    {seatsPerSlot > 1 ? `Full · ${seatsPerSlot}/${seatsPerSlot} seats` : `${booked.patient_name} (${booked.scheduled_by})`}
                                  </Text>
                                );
                              if (seatsPerSlot > 1 && n > 0)
                                return (
                                  <Text style={styles.bookedInfo} numberOfLines={1}>
                                    {n}/{seatsPerSlot} seats booked
                                  </Text>
                                );
                              return null;
                            })()}
                          </View>
                        );
                      })}
                    </View>
                  </View>
                ))}

              {/* Open-window mode — pick any start time; it auto-occupies the
            org-configured duration (e.g. 10:00 AM + 2h -> blocks to 12:00 PM). */}
              {formData.procedure_date &&
                schedMode === "open" &&
                (() => {
                  const commitTime = (
                    h: number | null,
                    m: number,
                    mer: "AM" | "PM",
                  ) => {
                    if (h == null) {
                      updateForm("procedure_time", "");
                      return;
                    }
                    let h24 = h % 12;
                    if (mer === "PM") h24 += 12;
                    updateForm(
                      "procedure_time",
                      `${String(h24).padStart(2, "0")}:${String(m).padStart(2, "0")}`,
                    );
                  };
                  const endTimeLabel = (() => {
                    if (openHour == null) return null;
                    let h24 = openHour % 12;
                    if (openMeridiem === "PM") h24 += 12;
                    const startMin = h24 * 60 + openMinute;
                    const endMin = startMin + Math.round(openWindowHours * 60);
                    const eh = Math.floor((endMin / 60) % 24);
                    const em = endMin % 60;
                    const suffix = eh >= 12 ? "PM" : "AM";
                    const eh12 = eh % 12 || 12;
                    return `${eh12}:${String(em).padStart(2, "0")} ${suffix}`;
                  })();
                  const existingBookings = Object.entries(bookedSlots);

                  const handleOpenPicker = () => {
                    setTempHour(
                      openHour ? String(openHour).padStart(2, "0") : "07",
                    );
                    setTempMinute(String(openMinute).padStart(2, "0"));
                    setTempMeridiem(openMeridiem);
                    setActiveInput("hour");
                    setShowOpenTimePicker(true);
                  };

                  return (
                    <View style={styles.fieldContainer}>
                      <Text style={styles.label}>
                        Time Slot <Text style={{ color: THEME.colors.danger }}>*</Text>
                      </Text>

                      <TouchableOpacity accessibilityRole="button"
                        style={styles.dropdown}
                        onPress={handleOpenPicker}
                        data-testid="open-mode-time-picker-btn"
                      >
                        <Text
                          style={[
                            styles.dropdownText,
                            openHour == null && { color: THEME.colors.textMuted },
                          ]}
                        >
                          {openHour != null
                            ? `${String(openHour).padStart(2, "0")}:${String(openMinute).padStart(2, "0")} ${openMeridiem}`
                            : "Select Time"}
                        </Text>
                        <Ionicons
                          name="time-outline"
                          size={20}
                          color={THEME.colors.primary}
                        />
                      </TouchableOpacity>

                      {/* Open-window time picker dialog modal (Material 3 style with Clock Face) */}
                      <Modal
                        visible={showOpenTimePicker}
                        transparent={true}
                        animationType="fade"
                        onRequestClose={() => setShowOpenTimePicker(false)}
                      >
<ToastHost />
                        <Pressable accessible={false}
                          style={styles.timeModalOverlay}
                          onPress={() => setShowOpenTimePicker(false)}
                        >
                          <Pressable accessible={false}
                            style={styles.timeModalContainer}
                            onPress={() => {}}
                          >
                            <Text style={styles.timeModalTitle}>
                              Select time
                            </Text>

                            <View style={styles.timeModalInputRow}>
                              {/* Hour Box */}
                              <View style={{ alignItems: "center" }}>
                                <TouchableOpacity accessibilityRole="button"
                                  style={[
                                    styles.timeModalBox,
                                    activeInput === "hour" &&
                                      styles.timeModalBoxActive,
                                  ]}
                                  onPress={() => setActiveInput("hour")}
                                >
                                  <TextInput
                                    style={styles.timeModalInput}
                                    value={tempHour}
                                    onChangeText={(v) => {
                                      const clean = v.replace(/[^0-9]/g, "");
                                      setTempHour(clean);
                                      if (clean.length === 2) {
                                        setActiveInput("minute");
                                      }
                                    }}
                                    keyboardType="number-pad"
                                    maxLength={2}
                                    placeholder="00"
                                    placeholderTextColor={THEME.colors.placeholder}
                                    onFocus={() => setActiveInput("hour")}
                                    selectTextOnFocus={true}
                                  />
                                </TouchableOpacity>
                                <Text style={styles.timeModalSubLabel}>
                                  Hour
                                </Text>
                              </View>

                              {/* Colon */}
                              <Text style={styles.timeModalColon}>:</Text>

                              {/* Minute Box */}
                              <View style={{ alignItems: "center" }}>
                                <TouchableOpacity accessibilityRole="button"
                                  style={[
                                    styles.timeModalBox,
                                    activeInput === "minute" &&
                                      styles.timeModalBoxActive,
                                  ]}
                                  onPress={() => setActiveInput("minute")}
                                >
                                  <TextInput
                                    style={styles.timeModalInput}
                                    value={tempMinute}
                                    onChangeText={(v) => {
                                      const clean = v.replace(/[^0-9]/g, "");
                                      setTempMinute(clean);
                                    }}
                                    keyboardType="number-pad"
                                    maxLength={2}
                                    placeholder="00"
                                    placeholderTextColor={THEME.colors.placeholder}
                                    onFocus={() => setActiveInput("minute")}
                                    selectTextOnFocus={true}
                                  />
                                </TouchableOpacity>
                                <Text style={styles.timeModalSubLabel}>
                                  Minute
                                </Text>
                              </View>

                              {/* AM/PM Toggle */}
                              <View style={styles.timeModalMeridiemContainer}>
                                <TouchableOpacity accessibilityRole="button"
                                  style={[
                                    styles.timeModalMeridiemBtn,
                                    tempMeridiem === "AM" &&
                                      styles.timeModalMeridiemBtnActive,
                                    {
                                      borderBottomWidth: 0.5,
                                      borderBottomColor: THEME.colors.borderStrong,
                                    },
                                  ]}
                                  onPress={() => setTempMeridiem("AM")}
                                >
                                  <Text
                                    style={[
                                      styles.timeModalMeridiemText,
                                      tempMeridiem === "AM" &&
                                        styles.timeModalMeridiemTextActive,
                                    ]}
                                  >
                                    AM
                                  </Text>
                                </TouchableOpacity>
                                <TouchableOpacity accessibilityRole="button"
                                  style={[
                                    styles.timeModalMeridiemBtn,
                                    tempMeridiem === "PM" &&
                                      styles.timeModalMeridiemBtnActive,
                                    {
                                      borderTopWidth: 0.5,
                                      borderTopColor: THEME.colors.borderStrong,
                                    },
                                  ]}
                                  onPress={() => setTempMeridiem("PM")}
                                >
                                  <Text
                                    style={[
                                      styles.timeModalMeridiemText,
                                      tempMeridiem === "PM" &&
                                        styles.timeModalMeridiemTextActive,
                                    ]}
                                  >
                                    PM
                                  </Text>
                                </TouchableOpacity>
                              </View>
                            </View>

                            {/* Clock Dial Face */}
                            {showDialMode &&
                              (() => {
                                const dialSize = 220;
                                const center = dialSize / 2;
                                const handLength = 70;

                                const angle = (() => {
                                  if (activeInput === "hour") {
                                    const val = parseInt(tempHour, 10) || 12;
                                    return (val * 30 - 90) * (Math.PI / 180);
                                  } else {
                                    const val = parseInt(tempMinute, 10) || 0;
                                    return (val * 6 - 90) * (Math.PI / 180);
                                  }
                                })();

                                const targetX =
                                  center + handLength * Math.cos(angle);
                                const targetY =
                                  center + handLength * Math.sin(angle);

                                return (
                                  <View style={styles.clockDial}>
                                    <Svg
                                      height={dialSize}
                                      width={dialSize}
                                      style={StyleSheet.absoluteFill}
                                    >
                                      {/* Line connecting pivot to number */}
                                      <Line
                                        x1={center}
                                        y1={center}
                                        x2={targetX}
                                        y2={targetY}
                                        stroke={THEME.colors.primary}
                                        strokeWidth="2.5"
                                      />
                                      {/* Inner circle pivot */}
                                      <Circle
                                        cx={center}
                                        cy={center}
                                        r="4"
                                        fill={THEME.colors.primary}
                                      />
                                    </Svg>

                                    {/* Hours 1-12 or Minutes 0-55 */}
                                    {activeInput === "hour"
                                      ? [
                                          12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
                                        ].map((h) => {
                                          const theta =
                                            (h * 30 - 90) * (Math.PI / 180);
                                          const numX =
                                            center +
                                            handLength * Math.cos(theta) -
                                            16;
                                          const numY =
                                            center +
                                            handLength * Math.sin(theta) -
                                            16;
                                          const isSelected =
                                            parseInt(tempHour, 10) === h ||
                                            (h === 12 &&
                                              parseInt(tempHour, 10) === 0);
                                          return (
                                            <TouchableOpacity accessibilityRole="button"
                                              key={h}
                                              style={[
                                                styles.clockNumberBox,
                                                { left: numX, top: numY },
                                                isSelected &&
                                                  styles.clockNumberBoxSelected,
                                              ]}
                                              onPress={() => {
                                                setTempHour(
                                                  String(h).padStart(2, "0"),
                                                );
                                                setActiveInput("minute");
                                              }}
                                            >
                                              <Text
                                                style={[
                                                  styles.clockNumberText,
                                                  isSelected &&
                                                    styles.clockNumberTextSelected,
                                                ]}
                                              >
                                                {h}
                                              </Text>
                                            </TouchableOpacity>
                                          );
                                        })
                                      : [
                                          0, 5, 10, 15, 20, 25, 30, 35, 40, 45,
                                          50, 55,
                                        ].map((m) => {
                                          const theta =
                                            ((m / 5) * 30 - 90) *
                                            (Math.PI / 180);
                                          const numX =
                                            center +
                                            handLength * Math.cos(theta) -
                                            16;
                                          const numY =
                                            center +
                                            handLength * Math.sin(theta) -
                                            16;
                                          const isSelected =
                                            parseInt(tempMinute, 10) === m;
                                          return (
                                            <TouchableOpacity accessibilityRole="button"
                                              key={m}
                                              style={[
                                                styles.clockNumberBox,
                                                { left: numX, top: numY },
                                                isSelected &&
                                                  styles.clockNumberBoxSelected,
                                              ]}
                                              onPress={() => {
                                                setTempMinute(
                                                  String(m).padStart(2, "0"),
                                                );
                                              }}
                                            >
                                              <Text
                                                style={[
                                                  styles.clockNumberText,
                                                  isSelected &&
                                                    styles.clockNumberTextSelected,
                                                ]}
                                              >
                                                {m === 0 ? "00" : m}
                                              </Text>
                                            </TouchableOpacity>
                                          );
                                        })}
                                  </View>
                                );
                              })()}

                            {/* Bottom Action buttons */}
                            <View
                              style={[
                                styles.timeModalFooter,
                                { marginTop: showDialMode ? 24 : 12 },
                              ]}
                            >
                              <TouchableOpacity accessibilityRole="button" accessibilityLabel={showDialMode ? "Type the time" : "Pick time on a clock"}
                                onPress={() => setShowDialMode((prev) => !prev)}
                                style={{ padding: 4 }}
                              >
                                <MaterialCommunityIcons
                                  name={
                                    showDialMode
                                      ? "keyboard-outline"
                                      : "clock-outline"
                                  }
                                  size={24}
                                  color={THEME.colors.textSecondary}
                                />
                              </TouchableOpacity>
                              <View style={{ flexDirection: "row", gap: 20 }}>
                                <TouchableOpacity accessibilityRole="button"
                                  onPress={() => setShowOpenTimePicker(false)}
                                >
                                  <Text style={styles.timeModalFooterText}>
                                    Cancel
                                  </Text>
                                </TouchableOpacity>
                                <TouchableOpacity accessibilityRole="button"
                                  onPress={() => {
                                    const h = parseInt(tempHour, 10);
                                    const m = parseInt(tempMinute, 10);
                                    if (isNaN(h) || h < 1 || h > 12) {
                                      notify(
                                        "Invalid Hour",
                                        "Please enter a valid hour (1-12).",
                                      );
                                      return;
                                    }
                                    if (isNaN(m) || m < 0 || m > 59) {
                                      notify(
                                        "Invalid Minute",
                                        "Please enter a valid minute (0-59).",
                                      );
                                      return;
                                    }
                                    setOpenHour(h);
                                    setOpenMinute(m);
                                    setOpenMeridiem(tempMeridiem);
                                    commitTime(h, m, tempMeridiem);
                                    setShowOpenTimePicker(false);
                                  }}
                                >
                                  <Text style={styles.timeModalFooterText}>
                                    OK
                                  </Text>
                                </TouchableOpacity>
                              </View>
                            </View>
                          </Pressable>
                        </Pressable>
                      </Modal>

                      {endTimeLabel && (
                        <Text
                          style={[
                            styles.bookedInfo,
                            {
                              textAlign: "left",
                              marginTop: 8,
                              maxWidth: "100%",
                            },
                          ]}
                        >
                          Occupies until {endTimeLabel} ({openWindowHours}h
                          slot)
                        </Text>
                      )}
                      {existingBookings.length > 0 && (
                        <View style={{ marginTop: 8 }}>
                          <Text
                            style={{
                              fontSize: 12,
                              fontWeight: "700",
                              color: THEME.colors.textMuted,
                              marginBottom: 4,
                            }}
                          >
                            Already booked today:
                          </Text>
                          {existingBookings.map(([t, info]) => (
                            <Text
                              key={t}
                              style={[
                                styles.bookedInfo,
                                { textAlign: "left", maxWidth: "100%" },
                              ]}
                              numberOfLines={1}
                            >
                              {formatTimeLabelLocal(t)} — {info.patient_name} (
                              {info.scheduled_by})
                            </Text>
                          ))}
                        </View>
                      )}
                    </View>
                  );
                })()}
              <AssistantPicker
                valueId={formData.assistant_id}
                valueName={formData.assistant_name}
                onChange={(id, name) => {
                  updateForm("assistant_id", id);
                  updateForm("assistant_name", name);
                }}
              />
            </View>
    </>
  );
}
