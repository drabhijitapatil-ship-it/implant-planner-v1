import { THEME } from '@/constants/theme';
import React, { useCallback, useEffect, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  RefreshControl,
  ActivityIndicator,
  Alert,
  TextInput,
  Modal,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { TouchableOpacity } from "@/components/Touchable";
import ScrollView from "@/components/KeyboardAwareScrollView";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import api from "../../utils/api";
import { useAuth } from "../../contexts/AuthContext";
import CenteredHeader from "../../components/CenteredHeader";
import { notify } from '../../utils/toast';
import ToastHost from '../../components/ToastHost';
import { EmptyState, ErrorState, ListSkeleton } from '../../components/ListState';
import { loadErrorText } from '../../utils/loadError';

/**
 * Department management. Org admin only (user.is_admin) — a department
 * incharge cannot reach this screen, mirroring the backend's
 * _require_org_admin gate on POST/PUT /departments.
 *
 * Assigning a department incharge needs a real department _id, so it's only
 * offered once one exists — for a brand-new department, creating it flips
 * the same modal from "New Department" into "Manage Department" in place
 * (editingDept gets set to the just-created dept) so it reads as one
 * continuous action instead of a create-then-go-find-it-again flow.
 */

type Department = { id: string; name: string; color?: string };
type InchargeUser = {
  id: string;
  name: string;
  email: string;
  department_id?: string | null;
  department_ids?: string[];
  role?: string;
  is_admin?: boolean;
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_INCHARGES_PER_DEPT = 2;

// Mirrors backend DEPARTMENT_COLOR_PALETTE — a fixed set of distinct swatches
// so departments stay visually distinguishable across the whole app (badges,
// filter chips, dashboard cards, student/supervisor headers).
// Pastel palette — mirrors backend DEPARTMENT_COLOR_PALETTE. Light enough
// that dark text/icons on top always stay readable, so every badge/chip
// that uses a department color pairs it with a fixed dark foreground
// (DEPARTMENT_COLOR_TEXT) instead of white.
const DEPARTMENT_COLOR_PALETTE = [
  "#BBDEFB",
  "#E1BEE7",
  "#C8E6C9",
  "#FFE0B2",
  "#F8BBD0",
  "#B2EBF2",
  "#D1C4E9",
  "#FFCDD2",
  "#B2DFDB",
  "#FFECB3",
];
const DEPARTMENT_COLOR_TEXT = THEME.colors.textBody;

function generatePassword(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%";
  let pw = "";
  for (let i = 0; i < 10; i++)
    pw += chars[Math.floor(Math.random() * chars.length)];
  return pw;
}

export default function DepartmentsScreen() {
  const { user } = useAuth();
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const [showModal, setShowModal] = useState(false);
  const [editingDept, setEditingDept] = useState<Department | null>(null);
  const [entityType, setEntityType] = useState<"department" | "unit">("department");
  const [nameInput, setNameInput] = useState("");
  const [colorInput, setColorInput] = useState(DEPARTMENT_COLOR_PALETTE[0]);
  const [saving, setSaving] = useState(false);

  const isUnit = editingDept
    ? (entityType === "unit" || /\bunit\b/i.test(editingDept.name))
    : entityType === "unit";
  const entityLabel = isUnit ? "Unit" : "Department";

  // Incharges assigned to editingDept, plus org-wide implant_incharge users
  // with no department yet (eligible to be assigned here).
  const [assignedIncharges, setAssignedIncharges] = useState<InchargeUser[]>(
    [],
  );
  const [unassignedIncharges, setUnassignedIncharges] = useState<
    InchargeUser[]
  >([]);
  const [loadingIncharges, setLoadingIncharges] = useState(false);
  const [assigning, setAssigning] = useState(false);

  const [showAssignPicker, setShowAssignPicker] = useState(false);
  const [showNewInchargeForm, setShowNewInchargeForm] = useState(false);
  const [newIncharge, setNewIncharge] = useState({ name: "", email: "" });
  // Live duplicate-email check while onboarding a new incharge — flags an
  // already-registered email before submit instead of only surfacing it as
  // a generic error after Create & Assign fails.
  const [emailStatus, setEmailStatus] = useState<
    "idle" | "checking" | "exists" | "available"
  >("idle");

  useEffect(() => {
    const email = newIncharge.email.trim();
    if (!EMAIL_RE.test(email)) {
      setEmailStatus("idle");
      return;
    }
    setEmailStatus("checking");
    const timer = setTimeout(() => {
      api
        .get("/users/check-email", { params: { email } })
        .then((res) =>
          setEmailStatus(res.data?.exists ? "exists" : "available"),
        )
        .catch(() => setEmailStatus("idle"));
    }, 400);
    return () => clearTimeout(timer);
  }, [newIncharge.email]);

  const loadDepartments = useCallback(async () => {
    try {
      const res = await api.get("/departments");
      setDepartments(res.data?.departments || []);
      setLoadError(null);
    } catch (error) {
      setLoadError(loadErrorText(error));
      console.error("Failed to load departments:", error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadDepartments();
  }, [loadDepartments]);

  const onRefresh = () => {
    setRefreshing(true);
    loadDepartments();
  };

  const loadIncharges = useCallback(async (deptId: string) => {
    setLoadingIncharges(true);
    try {
      // A department incharge can be an Implant In-Charge, an Administrator,
      // or the Org Admin — fetched separately by is_admin since a clinic org
      // stores the owner's role as "chief_dentist" etc, which wouldn't match
      // either role filter above.
      const [inchargeRes, adminRes, orgAdminRes] = await Promise.all([
        api.get("/users", { params: { role: "implant_incharge" } }),
        api.get("/users", { params: { role: "administrator" } }),
        api.get("/users", { params: { is_admin: true } }),
      ]);
      const userMap = new Map<string, InchargeUser>();
      [
        ...(inchargeRes.data || []),
        ...(adminRes.data || []),
        ...(orgAdminRes.data || []),
      ].forEach((u: InchargeUser) => {
        userMap.set(u.id, u);
      });
      const all = Array.from(userMap.values());
      const getDeptIds = (u: InchargeUser): string[] => {
        if (Array.isArray(u.department_ids) && u.department_ids.length > 0) {
          return u.department_ids;
        }
        return u.department_id ? [u.department_id] : [];
      };
     
       
      setAssignedIncharges(all.filter((u) => getDeptIds(u).includes(deptId)));
      setUnassignedIncharges(
        all.filter(
          (u) =>
            !getDeptIds(u).includes(deptId) &&
            getDeptIds(u).length < MAX_INCHARGES_PER_DEPT,
        ),
      );
    } catch (error) {
      console.error("Failed to load incharges:", error);
    } finally {
      setLoadingIncharges(false);
    }
  }, []);

  // Keyed on editingDept alone — NOT showModal. The assign-picker/new-incharge
  // sub-modals hide this screen's own modal (showModal false) while they're
  // open, to avoid the two-stacked-native-Modal iOS freeze; if this effect
  // depended on showModal too, that hide would wipe assigned/unassigned right
  // as the picker opens, showing "no available" every time.
  useEffect(() => {
    if (editingDept) {
      loadIncharges(editingDept.id);
    } else {
      setAssignedIncharges([]);
      setUnassignedIncharges([]);
    }
  }, [editingDept, loadIncharges]);

  const openCreateModal = () => {
    setEditingDept(null);
    setEntityType("department");
    setNameInput("");
    // Rotate through the palette by current department count so a new
    // department doesn't default to the same color as the last one created.
    setColorInput(
      DEPARTMENT_COLOR_PALETTE[
        departments.length % DEPARTMENT_COLOR_PALETTE.length
      ],
    );
    setShowModal(true);
  };

  const openEditModal = (dept: Department) => {
    setEditingDept(dept);
    setNameInput(dept.name);
    setColorInput(dept.color || DEPARTMENT_COLOR_PALETTE[0]);
    setEntityType(/\bunit\b/i.test(dept.name) ? "unit" : "department");
    setShowModal(true);
  };

  const handleSave = async () => {
    const name = nameInput.trim();
    if (!name) {
      notify("Error", `${entityLabel} name is required`);
      return;
    }
    setSaving(true);
    try {
      if (editingDept) {
        await api.put(`/departments/${editingDept.id}`, {
          name,
          color: colorInput,
        });
        setShowModal(false);
      } else {
        const res = await api.post("/departments", { name, color: colorInput });
        // Switch into "manage" mode for the dept just created — modal stays
        // open so incharge assignment is right there, not a separate trip.
        setEditingDept({
          id: res.data.id,
          name: res.data.name,
          color: res.data.color,
        });
      }
      loadDepartments();
    } catch (error: any) {
      notify(
        "Error",
        error.response?.data?.detail || `Failed to save ${entityLabel.toLowerCase()}`,
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteDepartment = () => {
    if (!editingDept) return;
    Alert.alert(
      `Delete ${entityLabel}`,
      `Delete "${editingDept.name}"? This only works if no users are assigned to it — cases already created under it keep their history either way.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            setSaving(true);
            try {
              await api.delete(`/departments/${editingDept.id}`);
              setShowModal(false);
              loadDepartments();
            } catch (error: any) {
              notify(
                "Error",
                error.response?.data?.detail || `Failed to delete ${entityLabel.toLowerCase()}`,
              );
            } finally {
              setSaving(false);
            }
          },
        },
      ],
    );
  };

  // Stacking two native <Modal>s at once (the department modal + the
  // assign-picker/new-incharge modal on top of it) is a known cause of the
  // whole screen going unresponsive on iOS — only one is ever visible at a
  // time, hiding the department modal while its sub-modal is open and
  // restoring it after.
  const openAssignPicker = () => {
    setShowModal(false);
    setShowAssignPicker(true);
  };
  const closeAssignPicker = () => {
    setShowAssignPicker(false);
    setShowModal(true);
  };
  const openNewInchargeForm = () => {
    setEmailStatus("idle");
    setShowModal(false);
    setShowNewInchargeForm(true);
  };
  const closeNewInchargeForm = () => {
    setEmailStatus("idle");
    setShowNewInchargeForm(false);
    setShowModal(true);
  };

  const handleAssignExisting = async (u: InchargeUser) => {
    if (!editingDept) return;
    setAssigning(true);
    try {
      await api.put(`/users/${u.id}`, { add_department_id: editingDept.id });
      closeAssignPicker();
      loadIncharges(editingDept.id);
    } catch (error: any) {
      notify(
        "Error",
        error.response?.data?.detail || "Failed to assign incharge",
      );
    } finally {
      setAssigning(false);
    }
  };

  const handleRemoveIncharge = (u: InchargeUser) => {
    if (!editingDept) return;
    Alert.alert(
      "Remove Incharge",
      `Remove ${u.name} from ${editingDept.name}?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: async () => {
            try {
              await api.put(`/users/${u.id}`, {
                remove_department_id: editingDept.id,
              });
              loadIncharges(editingDept.id);
            } catch (error: any) {
              notify(
                "Error",
                error.response?.data?.detail || "Failed to remove incharge",
              );
            }
          },
        },
      ],
    );
  };

  const handleCreateIncharge = async () => {
    if (!editingDept) return;
    const name = newIncharge.name.trim();
    const email = newIncharge.email.trim();
    if (!name || !EMAIL_RE.test(email)) {
      notify("Error", "A valid name and email are required");
      return;
    }
    if (emailStatus === "exists") {
      notify("Error", "A user with this email is already registered");
      return;
    }
    setAssigning(true);
    const password = generatePassword();
    try {
      const resp = await api.post("/users", {
        name,
        email,
        password,
        role: "implant_incharge",
        department_id: editingDept.id,
      });
      closeNewInchargeForm();
      setNewIncharge({ name: "", email: "" });
      loadIncharges(editingDept.id);
      notify(
        "Incharge Created",
        resp.data?.email_sent
          ? `${name} has been added as Implant In-Charge for ${editingDept.name}. Login credentials were emailed to them.`
          : `${name} has been added as Implant In-Charge for ${editingDept.name}. Credentials email failed — share this password manually: ${password}`,
      );
    } catch (error: any) {
      notify(
        "Error",
        error.response?.data?.detail || "Failed to create incharge",
      );
    } finally {
      setAssigning(false);
    }
  };

  if (!user?.is_admin) {
    return (
      <SafeAreaView style={styles.container}>
        <CenteredHeader
          title="Departments and Units"
          fallback="/(tabs)/user-management"
        />
        <View style={styles.accessDenied}>
          <Ionicons name="lock-closed" size={48} color={THEME.colors.iconMuted} />
          <Text style={styles.accessDeniedText}>Access Restricted</Text>
          <Text style={styles.accessDeniedSubtext}>
            Only the organization admin can manage departments and units
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  const atCap = assignedIncharges.length >= MAX_INCHARGES_PER_DEPT;

  return (
    <SafeAreaView style={styles.container}>
      <CenteredHeader
        title="Departments and Units"
        subtitle={`${departments.length} total`}
        fallback="/(tabs)/user-management"
      />

      {loading ? (
        <ListSkeleton />
      ) : (
        <FlatList
          data={departments}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
          }
          ListHeaderComponent={
            <Text style={styles.hint}>
              Each department or unit gets its own Implant Incharge,
              Supervisors, and Students. Each department or unit will be
              isolated from each other, under one organization.{"\n"}Tap + to
              add a new Department or Unit.
            </Text>
          }
          renderItem={({ item }) => (
            <TouchableOpacity accessibilityRole="button"
              style={styles.deptCard}
              onPress={() => openEditModal(item)}
              data-testid={`department-card-${item.id}`}
            >
              <View
                style={[
                  styles.deptIconBg,
                  {
                    backgroundColor: item.color || DEPARTMENT_COLOR_PALETTE[0],
                  },
                ]}
              >
                <Ionicons
                  name={
                    /\bunit\b/i.test(item.name)
                      ? "grid-outline"
                      : "business-outline"
                  }
                  size={20}
                  color={DEPARTMENT_COLOR_TEXT}
                />
              </View>
              <Text style={styles.deptName} numberOfLines={1}>
                {item.name}
              </Text>
              <Ionicons name="create-outline" size={18} color={THEME.colors.iconMuted} />
            </TouchableOpacity>
          )}
          ListEmptyComponent={
            loadError
              ? <ErrorState message={loadError} onRetry={() => { setLoading(true); loadDepartments(); }} />
              : <EmptyState icon="business-outline" title="No departments or units yet" hint="Create one to start splitting cases and users by department or unit." />
          }
        />
      )}

      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Add"
        style={styles.fab}
        onPress={openCreateModal}
        data-testid="create-department-fab"
      >
        <Ionicons name="add" size={24} color={THEME.colors.textInverse} />
      </TouchableOpacity>

      <Modal
        visible={showModal}
        animationType="slide"
        transparent
        onRequestClose={() => setShowModal(false)}
      >
<ToastHost />
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.modalContent} data-testid="department-modal">
              <ScrollView
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
              >
                <View style={styles.modalHeader}>
                  <Text accessibilityRole="header" style={styles.modalTitle}>
                    {editingDept
                      ? editingDept.name
                      : isUnit
                        ? "New Unit"
                        : "New Department"}
                  </Text>
                  <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close" onPress={() => setShowModal(false)}>
                    <Ionicons name="close" size={24} color={THEME.colors.textSecondary} />
                  </TouchableOpacity>
                </View>

                {!editingDept && (
                  <View style={styles.createTypeContainer}>
                    <Text style={styles.createPromptLabel}>Create</Text>
                    <View style={styles.tabBar}>
                      <TouchableOpacity accessibilityRole="button"
                        style={[
                          styles.tabBtn,
                          entityType === "department" && styles.tabBtnActive,
                        ]}
                        onPress={() => setEntityType("department")}
                        data-testid="create-tab-department"
                      >
                        <Ionicons
                          name="business-outline"
                          size={16}
                          color={
                            entityType === "department" ? THEME.colors.primary : THEME.colors.textMuted
                          }
                        />
                        <Text
                          style={[
                            styles.tabBtnText,
                            entityType === "department" &&
                              styles.tabBtnTextActive,
                          ]}
                        >
                          Department
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity accessibilityRole="button"
                        style={[
                          styles.tabBtn,
                          entityType === "unit" && styles.tabBtnActive,
                        ]}
                        onPress={() => setEntityType("unit")}
                        data-testid="create-tab-unit"
                      >
                        <Ionicons
                          name="grid-outline"
                          size={16}
                          color={entityType === "unit" ? THEME.colors.primary : THEME.colors.textMuted}
                        />
                        <Text
                          style={[
                            styles.tabBtnText,
                            entityType === "unit" && styles.tabBtnTextActive,
                          ]}
                        >
                          Unit
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                )}

                <Text style={styles.inputLabel}>
                  {isUnit ? "Unit Name" : "Department Name"}
                </Text>
                <TextInput
                  style={styles.input}
                  placeholder={isUnit ? "e.g. Unit 1" : "e.g. Prosthodontics"}
                  placeholderTextColor={THEME.colors.placeholder}
                  value={nameInput}
                  onChangeText={setNameInput}
                  autoFocus={!editingDept}
                  data-testid="department-name-input"
                />

                <Text style={styles.inputLabel}>Color</Text>
                <View
                  style={styles.colorSwatchRow}
                  data-testid="department-color-picker"
                >
                  {DEPARTMENT_COLOR_PALETTE.map((c) => (
                    <TouchableOpacity accessibilityRole="radio" accessibilityLabel={`Colour ${c}`} accessibilityState={{ checked: colorInput === c }}
                      key={c}
                      style={[
                        styles.colorSwatch,
                        { backgroundColor: c },
                        colorInput === c && styles.colorSwatchSelected,
                      ]}
                      onPress={() => setColorInput(c)}
                      data-testid={`department-color-${c}`}
                    >
                      {colorInput === c && (
                        <Ionicons
                          name="checkmark"
                          size={16}
                          color={DEPARTMENT_COLOR_TEXT}
                        />
                      )}
                    </TouchableOpacity>
                  ))}
                </View>

                <TouchableOpacity accessibilityRole="button"
                  style={[styles.saveBtn, saving && styles.btnDisabled]}
                  onPress={handleSave}
                  disabled={saving}
                  data-testid="submit-department"
                >
                  {saving ? (
                    <ActivityIndicator color={THEME.colors.textInverse} />
                  ) : (
                    <Text style={styles.saveBtnText}>
                      {editingDept
                        ? "Save Name"
                        : isUnit
                          ? "Create Unit"
                          : "Create Department"}
                    </Text>
                  )}
                </TouchableOpacity>

                {/* Incharge assignment — only once the department actually
                  exists (either editing an existing one, or right after
                  creating a new one above). */}
                {editingDept && (
                  <View style={styles.inchargeSection}>
                    <Text style={styles.inputLabel}>
                      {isUnit ? "Unit Incharge" : "Department Incharge"}
                    </Text>

                    {loadingIncharges ? (
                      <ActivityIndicator
                        color={THEME.colors.primary}
                        style={{ marginVertical: 8 }}
                      />
                    ) : (
                      <>
                        {assignedIncharges.length === 0 && (
                          <Text style={styles.hintSmall}>
                            No incharge assigned yet
                          </Text>
                        )}
                        {assignedIncharges.map((u) => (
                          <View
                            key={u.id}
                            style={styles.inchargeRow}
                            data-testid={`assigned-incharge-${u.id}`}
                          >
                            <View style={styles.inchargeAvatarBg}>
                              <Ionicons
                                name="person"
                                size={16}
                                color={THEME.colors.primary}
                              />
                            </View>
                            <View style={{ flex: 1 }}>
                              <View
                                style={{
                                   flexDirection: "row",
                                   alignItems: "center",
                                   gap: 6,
                                }}
                              >
                                <Text style={styles.inchargeName}>
                                  {u.name}
                                </Text>
                                <View style={styles.roleBadge}>
                                  <Text style={styles.roleBadgeText}>
                                    {u.role === "administrator"
                                      ? "Admin"
                                      : "Implant In-Charge"}
                                  </Text>
                                </View>
                              </View>
                              <Text style={styles.inchargeEmail}>
                                {u.email}
                              </Text>
                            </View>
                            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Clear"
                              onPress={() => handleRemoveIncharge(u)}
                              data-testid={`remove-incharge-${u.id}`}
                              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                            >
                              <Ionicons
                                name="close-circle-outline"
                                size={22}
                                color={THEME.colors.danger}
                              />
                            </TouchableOpacity>
                          </View>
                        ))}

                        {atCap ? (
                          <Text style={styles.hintSmall}>
                            Maximum {MAX_INCHARGES_PER_DEPT} incharges reached
                            for this {isUnit ? "unit" : "department"}
                          </Text>
                        ) : (
                          <View style={styles.inchargeActionsRow}>
                            <TouchableOpacity accessibilityRole="button"
                              style={styles.inchargeActionBtn}
                              onPress={openAssignPicker}
                              data-testid="assign-existing-incharge-btn"
                            >
                              <Ionicons
                                name="link-outline"
                                size={16}
                                color={THEME.colors.primary}
                              />
                              <Text style={styles.inchargeActionBtnText}>
                                Assign Existing
                              </Text>
                            </TouchableOpacity>
                            <TouchableOpacity accessibilityRole="button"
                              style={styles.inchargeActionBtn}
                              onPress={openNewInchargeForm}
                              data-testid="create-new-incharge-btn"
                            >
                              <Ionicons
                                name="person-add-outline"
                                size={16}
                                color={THEME.colors.primary}
                              />
                              <Text style={styles.inchargeActionBtnText}>
                                Create New
                              </Text>
                            </TouchableOpacity>
                          </View>
                        )}
                      </>
                    )}
                  </View>
                )}

                {editingDept && (
                  <TouchableOpacity accessibilityRole="button"
                    style={[styles.deleteBtn, saving && styles.btnDisabled]}
                    onPress={handleDeleteDepartment}
                    disabled={saving}
                    data-testid="delete-department-btn"
                  >
                    <Ionicons name="trash-outline" size={16} color={THEME.colors.danger} />
                    <Text style={styles.deleteBtnText}>
                      Delete {isUnit ? "Unit" : "Department"}
                    </Text>
                  </TouchableOpacity>
                )}
              </ScrollView>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Assign an existing org-wide Implant In-Charge to editingDept */}
      <Modal visible={showAssignPicker} animationType="fade" transparent>
<ToastHost />
        <TouchableOpacity accessible={false}
          style={styles.pickerOverlay}
          activeOpacity={1}
          onPress={closeAssignPicker}
          data-testid="assign-picker-overlay"
        >
          <View style={styles.pickerSheet}>
            <Text style={styles.pickerTitle}>Assign Existing Incharge</Text>
            <ScrollView style={{ maxHeight: 360 }}>
              {unassignedIncharges.length === 0 ? (
                <Text style={styles.hintSmall}>
                  No available Implant In-Charge or Admin — create a new one
                  instead.
                </Text>
              ) : (
                unassignedIncharges.map((u) => {
                  const deptCount =
                    Array.isArray(u.department_ids) &&
                    u.department_ids.length > 0
                      ? u.department_ids.length
                      : u.department_id
                        ? 1
                        : 0;
                  return (
                    <TouchableOpacity accessibilityRole="button"
                      key={u.id}
                      style={styles.pickerItem}
                      onPress={() => handleAssignExisting(u)}
                      disabled={assigning}
                      data-testid={`assign-picker-option-${u.id}`}
                    >
                      <Ionicons
                        name="person-circle-outline"
                        size={20}
                        color={THEME.colors.textSecondary}
                      />
                      <View style={{ flex: 1 }}>
                        <View
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 6,
                            flexWrap: "wrap",
                          }}
                        >
                          <Text style={styles.pickerItemText}>{u.name}</Text>
                          <View style={styles.roleBadge}>
                            <Text style={styles.roleBadgeText}>
                              {u.is_admin
                                ? "Org Admin"
                                : u.role === "administrator"
                                  ? "Admin"
                                  : "Implant In-Charge"}
                            </Text>
                          </View>
                          {deptCount > 0 && (
                            <View
                              style={[
                                styles.roleBadge,
                                { backgroundColor: THEME.colors.primaryLight },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.roleBadgeText,
                                  { color: THEME.colors.primaryDark },
                                ]}
                              >
                                {deptCount} Dept{deptCount > 1 ? "s" : ""}
                              </Text>
                            </View>
                          )}
                        </View>
                        <Text style={styles.inchargeEmail}>{u.email}</Text>
                      </View>
                    </TouchableOpacity>
                  );
                })
              )}
            </ScrollView>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Create a brand-new Implant In-Charge directly into editingDept */}
      <Modal visible={showNewInchargeForm} animationType="slide" transparent>
<ToastHost />
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.modalContent} data-testid="new-incharge-modal">
              <View style={styles.modalHeader}>
                <Text accessibilityRole="header" style={styles.modalTitle}>New Implant In-Charge</Text>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close" onPress={closeNewInchargeForm}>
                  <Ionicons name="close" size={24} color={THEME.colors.textSecondary} />
                </TouchableOpacity>
              </View>

              <Text style={styles.inputLabel}>Full Name</Text>
              <TextInput accessibilityLabel="Full Name"
                style={styles.input}
                placeholder="Dr. Jane Doe"
                placeholderTextColor={THEME.colors.placeholder}
                value={newIncharge.name}
                onChangeText={(text) =>
                  setNewIncharge((v) => ({ ...v, name: text }))
                }
                data-testid="new-incharge-name-input"
              />

              <Text style={styles.inputLabel}>Email</Text>
              <TextInput accessibilityLabel="Email"
                style={[
                  styles.input,
                  emailStatus === "exists" && { borderColor: THEME.colors.danger },
                ]}
                placeholder="jane.doe@dental.edu"
                placeholderTextColor={THEME.colors.placeholder}
                value={newIncharge.email}
                onChangeText={(text) =>
                  setNewIncharge((v) => ({ ...v, email: text }))
                }
                keyboardType="email-address"
                autoCapitalize="none"
                data-testid="new-incharge-email-input"
              />
              {emailStatus === "checking" && (
                <Text
                  style={styles.hintSmall}
                  data-testid="new-incharge-email-checking"
                >
                  Checking email…
                </Text>
              )}
              {emailStatus === "exists" && (
                <Text
                  style={[styles.hintSmall, { color: THEME.colors.danger }]}
                  data-testid="new-incharge-email-exists"
                >
                  A user with this email is already registered
                </Text>
              )}
              {emailStatus === "available" && (
                <Text
                  style={[styles.hintSmall, { color: THEME.colors.success }]}
                  data-testid="new-incharge-email-available"
                >
                  Email is available
                </Text>
              )}

              <Text style={styles.hintSmall}>
                A password is generated automatically and emailed to them.
              </Text>

              <TouchableOpacity accessibilityRole="button"
                style={[
                  styles.saveBtn,
                  { marginTop: 12 },
                  (assigning ||
                    emailStatus === "exists" ||
                    emailStatus === "checking") &&
                    styles.btnDisabled,
                ]}
                onPress={handleCreateIncharge}
                disabled={
                  assigning ||
                  emailStatus === "exists" ||
                  emailStatus === "checking"
                }
                data-testid="submit-new-incharge"
              >
                {assigning ? (
                  <ActivityIndicator color={THEME.colors.textInverse} />
                ) : (
                  <Text style={styles.saveBtnText}>Create &amp; Assign</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.colors.surfaceSubtle },
  loadingContainer: { flex: 1, justifyContent: "center", alignItems: "center" },
  accessDenied: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 32,
    gap: 12,
  },
  accessDeniedText: { fontSize: 20, fontWeight: "700", color: THEME.colors.text },
  accessDeniedSubtext: { fontSize: 14, color: THEME.colors.textMuted, textAlign: "center" },
  listContent: { padding: 16, paddingBottom: 100 },
  hint: {
    fontSize: 13,
    color: THEME.colors.textMuted,
    lineHeight: 19,
    marginBottom: 16,
  },
  hintSmall: {
    fontSize: 12,
    color: THEME.colors.textMuted,
    marginTop: 4,
    marginBottom: 4,
  },
  deptCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: THEME.colors.surface,
    borderRadius: 12,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: THEME.colors.border,
    gap: 12,
  },
  deptIconBg: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: THEME.colors.primaryLight,
    alignItems: "center",
    justifyContent: "center",
  },
  deptName: { flex: 1, fontSize: 15, fontWeight: "600", color: THEME.colors.text },
  emptyState: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 64,
    gap: 8,
  },
  emptyText: { fontSize: 16, fontWeight: "700", color: THEME.colors.text },
  emptySubtext: {
    fontSize: 13,
    color: THEME.colors.textMuted,
    textAlign: "center",
    paddingHorizontal: 32,
  },
  fab: {
    position: "absolute",
    bottom: 24,
    right: 24,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: THEME.colors.primary,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: THEME.colors.black,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 4,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "flex-end",
  },
  modalContent: {
    backgroundColor: THEME.colors.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
    paddingBottom: 32,
    maxHeight: "85%",
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 16,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: "700",
    color: THEME.colors.text,
    flex: 1,
    marginRight: 8,
  },
  createTypeContainer: {
    marginBottom: 16,
  },
  createPromptLabel: {
    fontSize: 13,
    fontWeight: "600",
    color: THEME.colors.textSecondary,
    marginBottom: 8,
  },
  tabBar: {
    flexDirection: "row",
    backgroundColor: THEME.colors.background,
    borderRadius: 10,
    padding: 4,
    gap: 4,
  },
  tabBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 10,
    borderRadius: 8,
  },
  tabBtnActive: {
    backgroundColor: THEME.colors.surface,
    shadowColor: THEME.colors.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  tabBtnText: {
    fontSize: 14,
    fontWeight: "600",
    color: THEME.colors.textMuted,
  },
  tabBtnTextActive: {
    color: THEME.colors.primary,
    fontWeight: "700",
  },
  inputLabel: {
    fontSize: 13,
    fontWeight: "600",
    color: THEME.colors.textSecondary,
    marginBottom: 6,
  },
  colorSwatchRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    marginBottom: 4,
  },
  colorSwatch: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: "transparent",
  },
  colorSwatchSelected: { borderColor: THEME.colors.text },
  input: {
    borderWidth: 1,
    borderColor: THEME.colors.border,
    borderRadius: 10,
    padding: 12,
    fontSize: 15,
    color: THEME.colors.text,
    marginBottom: 20,
  },
  saveBtn: {
    backgroundColor: THEME.colors.primary,
    borderRadius: 10,
    padding: 14,
    alignItems: "center",
  },
  saveBtnText: { color: THEME.colors.textInverse, fontSize: 15, fontWeight: "700" },
  btnDisabled: { opacity: 0.6 },
  deleteBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    marginTop: 16,
    paddingVertical: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: THEME.colors.dangerBorder,
    backgroundColor: THEME.colors.dangerLight,
  },
  deleteBtnText: { fontSize: 13, fontWeight: "700", color: THEME.colors.danger },
  inchargeSection: {
    marginTop: 8,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: THEME.colors.border,
  },
  inchargeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.borderLight,
  },
  inchargeAvatarBg: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: THEME.colors.primaryLight,
    alignItems: "center",
    justifyContent: "center",
  },
  inchargeName: { fontSize: 14, fontWeight: "600", color: THEME.colors.text },
  inchargeEmail: { fontSize: 12, color: THEME.colors.textMuted },
  roleBadge: {
    backgroundColor: THEME.colors.surfaceMuted,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  roleBadgeText: { fontSize: 11, fontWeight: "700", color: THEME.colors.textBody },
  inchargeActionsRow: {
    flexDirection: "row",
    gap: 8,
    marginTop: 10,
  },
  inchargeActionBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderWidth: 1,
    borderColor: THEME.colors.primaryBorder,
    backgroundColor: THEME.colors.primaryLight,
    borderRadius: 10,
    paddingVertical: 10,
  },
  inchargeActionBtnText: { fontSize: 13, fontWeight: "700", color: THEME.colors.primary },
  pickerOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "center",
    padding: 24,
  },
  pickerSheet: {
    backgroundColor: THEME.colors.surface,
    borderRadius: 16,
    padding: 16,
    maxHeight: 420,
  },
  pickerTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: THEME.colors.text,
    marginBottom: 8,
  },
  pickerItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.borderLight,
  },
  pickerItemText: { fontSize: 14, color: THEME.colors.text, fontWeight: "600" },
});
