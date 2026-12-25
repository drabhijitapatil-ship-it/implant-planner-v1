import { isClinic, term } from '@/utils/clinic';
import { THEME } from '@/constants/theme';
import React, { useState, useEffect, useCallback } from "react";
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
  Image,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { TouchableOpacity } from "@/components/Touchable";
import ScrollView from "@/components/KeyboardAwareScrollView";
import { formatISTRelative, formatISTTime } from "../../utils/istTime";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import * as DocumentPicker from "expo-document-picker";
import { useRouter, useFocusEffect } from "expo-router";
import api from "../../utils/api";
import { useAuth } from "../../contexts/AuthContext";
import BackButton from "../../components/BackButton";
import { ROLE_OPTIONS, CLINIC_ROLE_OPTIONS } from "../../constants/checklist";
import { CARD_ROLE } from '../../utils/a11y';
import { notify } from '../../utils/toast';
import ToastHost from '../../components/ToastHost';
import { EmptyState, ErrorState, ListSkeleton } from '../../components/ListState';
import { loadErrorText } from '../../utils/loadError';

const ROLE_COLORS: Record<string, string> = {
  administrator: "#9C27B0",
  supervisor: "#2196F3",
  implant_incharge: "#FF9800",
  student: "#4CAF50",
  nurse: "#E91E63",
  chief_dentist: "#FF9800",
  dentist: "#2196F3",
  dental_assistant: "#E91E63",
  super_admin: "#212121",
};

const ROLE_DISPLAY: Record<string, string> = {
  administrator: "Administrator",
  supervisor: "Supervisor",
  implant_incharge: "Implant Incharge",
  student: "PG Student",
  nurse: "Nurse",
  chief_dentist: "Chief Dentist / Owner",
  dentist: "Dentist / Consultant",
  dental_assistant: "Dental Assistant",
  super_admin: "Super Admin",
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function generatePassword(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%";
  let pw = "";
  for (let i = 0; i < 10; i++)
    pw += chars[Math.floor(Math.random() * chars.length)];
  return pw;
}

type BulkRow = {
  id: string;
  name: string;
  email: string;
  role: string;
  // Per-row department override (org admin only) — set from the CSV
  // "department" column. Falls back to the batch-level picker when absent.
  department_id?: string | null;
};
type BulkResult = {
  name: string;
  email: string;
  password: string;
  success: boolean;
  error?: string;
  emailSent?: boolean;
};
type CsvRow = {
  name: string;
  email: string;
  role: string;
  rawRole: string;
  rawDepartment: string;
  departmentId: string | null;
  valid: boolean;
  error?: string;
};

// Minimal CSV parser — handles quoted fields (so names/emails with commas inside
// quotes survive) without pulling in a dependency for a 3-column format.
function parseCsvText(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += c;
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.some((f) => f.trim() !== "")) rows.push(row);
      row = [];
    } else {
      field += c;
    }
  }
  if (field !== "" || row.length) {
    row.push(field);
    if (row.some((f) => f.trim() !== "")) rows.push(row);
  }
  return rows;
}

export default function UserManagementScreen() {
  const { user } = useAuth();
  const router = useRouter();
  const [users, setUsers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [filterRole, setFilterRole] = useState("all");
  // "all" | "none" (org-wide, no department) | a department id.
  const [filterDepartment, setFilterDepartment] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState<"recent" | "name" | "role">("role");
  const [showSortModal, setShowSortModal] = useState(false);
  const [selectedUserForOptions, setSelectedUserForOptions] = useState<
    any | null
  >(null);
  const [optionsMenuPosition, setOptionsMenuPosition] = useState<{
    x: number;
    y: number;
  } | null>(null);

  const isSuperAdmin = user?.role === "super_admin";
  const isIncharge = user?.role === "implant_incharge";
  // Org owner — distinct from role. Can create/edit departments, assign any
  // user (incl. Implant In-Charges) to any department, or leave org-wide.
  const isOrgAdmin = !!user?.is_admin;
  // Department incharge: scoped to their own department, users they create
  // silently inherit it (no picker shown — see create/bulk/csv handlers below).
  const myDepartmentId = user?.department_id || null;

  // Departments list — used for the admin-only assignment picker and for the
  // department badge on each user card. Empty for super_admin (no fixed org)
  // and for orgs that haven't created any departments yet.
  const [departments, setDepartments] = useState<{ id: string; name: string }[]>([]);
  const fetchDepartments = () =>
    api
      .get("/departments")
      .then((res) => setDepartments(res.data?.departments || []))
      .catch(() => {});
  useEffect(() => {
    if (isSuperAdmin) return;
    fetchDepartments();
  }, [isSuperAdmin]);
  // Re-fetch whenever this screen regains focus — e.g. after creating a
  // department on the separate Departments screen and navigating back here.
  // The mount-only effect above left a stale list, so a just-created
  // department never showed up as an assignment target.
  useFocusEffect(
    useCallback(() => {
      if (isSuperAdmin) return;
      fetchDepartments();
    }, [isSuperAdmin])
  );
  const departmentName = (id?: string | null) =>
    departments.find((d) => d.id === id)?.name || null;

  // Create-flow department target (org admin only — null = org-wide, no department).
  const [selectedDepartmentId, setSelectedDepartmentId] = useState<string | null>(null);
  const [showDeptPicker, setShowDeptPicker] = useState(false);

  // Read-only banner atop the list — shows which org's users these are.
  const [myOrg, setMyOrg] = useState<{
    id: string;
    name: string;
    org_type: string;
    logo?: string | null;
    state?: string;
    state_of_registration?: string;
    state_of_practice?: string;
    registration_number?: string;
    enforce_scheduling_restriction?: boolean;
  } | null>(null);
  const fetchMyOrg = () =>
    api
      .get("/organizations/me")
      .then((res) => setMyOrg(res.data?.organization || null))
      .catch(() => {});
  useEffect(() => {
    fetchMyOrg();
  }, []);

  // super_admin has no org of its own — every create flow needs an explicit org
  // picked from every organization on the platform.
  const [orgs, setOrgs] = useState<
    { id: string; name: string; org_type: string }[]
  >([]);
  const [selectedOrgId, setSelectedOrgId] = useState<string | null>(null);
  const [showOrgPicker, setShowOrgPicker] = useState(false);
  const selectedOrg = orgs.find((o) => o.id === selectedOrgId) || null;

  useEffect(() => {
    if (!isSuperAdmin) return;
    api
      .get("/organizations")
      .then((res) => setOrgs(res.data?.organizations || []))
      .catch(() => {});
  }, [isSuperAdmin]);

  const effectiveOrgType = isSuperAdmin
    ? selectedOrg?.org_type
    : user?.org_type;
  const roleOptions =
    effectiveOrgType === "clinic" ? CLINIC_ROLE_OPTIONS : ROLE_OPTIONS;
  const defaultRole = roleOptions[0]?.value || "student";

  // Create modal state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createMode, setCreateMode] = useState<"single" | "multiple" | "csv">(
    "single",
  );
  const [creating, setCreating] = useState(false);
  const [newUser, setNewUser] = useState({
    name: "",
    email: "",
    password: "",
    role: "student",
  });

  // Bulk create state
  const [bulkRows, setBulkRows] = useState<BulkRow[]>([
    { id: "1", name: "", email: "", role: "student" },
  ]);
  const [bulkRolePickerRowId, setBulkRolePickerRowId] = useState<string | null>(
    null,
  );
  const [bulkCreating, setBulkCreating] = useState(false);
  const [bulkResults, setBulkResults] = useState<BulkResult[] | null>(null);

  // CSV mode state
  const [csvRows, setCsvRows] = useState<CsvRow[]>([]);
  const [csvFileName, setCsvFileName] = useState("");
  const [csvBusy, setCsvBusy] = useState(false);

  const openCreateModal = () => {
    setCreateMode("single");
    setSelectedOrgId(null);
    setSelectedDepartmentId(null);
    setNewUser({ name: "", email: "", password: "", role: defaultRole });
    setBulkRows([{ id: "1", name: "", email: "", role: defaultRole }]);
    setCsvRows([]);
    setCsvFileName("");
    setShowCreateModal(true);
  };

  const downloadCsvTemplate = async () => {
    const exampleRole = roleOptions[0]?.value || "student";
    // Department column only matters for the org admin — a department incharge's
    // uploads always inherit their own department server-side regardless of
    // what's in the CSV, so keep the template simpler for them.
    const csv = isOrgAdmin && departments.length > 0
      ? `name,email,role,department\nDr. Jane Doe,jane.doe@example.com,${exampleRole},${departments[0].name}\n`
      : `name,email,role\nDr. Jane Doe,jane.doe@example.com,${exampleRole}\n`;
    setCsvBusy(true);
    try {
      const uri = `${FileSystem.cacheDirectory}implanr_user_template.csv`;
      await FileSystem.writeAsStringAsync(uri, csv);
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, {
          mimeType: "text/csv",
          dialogTitle: "Save Implanr user template",
        });
      } else {
        notify("Template ready", `Saved to ${uri}`);
      }
    } catch (e: any) {
      notify("Error", e?.message || "Could not create the template file");
    } finally {
      setCsvBusy(false);
    }
  };

  const handleUploadCsv = async () => {
    try {
      const r = await DocumentPicker.getDocumentAsync({
        type: [
          "text/csv",
          "text/comma-separated-values",
          "application/vnd.ms-excel",
          "*/*",
        ],
        copyToCacheDirectory: true,
      });
      if (r.canceled || !r.assets?.length) return;
      const asset = r.assets[0];
      setCsvBusy(true);
      const content = await FileSystem.readAsStringAsync(asset.uri);
      const parsed = parseCsvText(content);
      if (parsed.length === 0) {
        notify("Empty CSV", "That file has no rows.");
        setCsvBusy(false);
        return;
      }
      const header = parsed[0].map((h) => h.trim().toLowerCase());
      const hasHeader =
        header.includes("name") &&
        header.includes("email") &&
        header.includes("role");
      const dataRows = hasHeader ? parsed.slice(1) : parsed;
      const nameIdx = hasHeader ? header.indexOf("name") : 0;
      const emailIdx = hasHeader ? header.indexOf("email") : 1;
      const roleIdx = hasHeader ? header.indexOf("role") : 2;
      // Optional 4th column — only meaningful for the org admin (a department
      // incharge's rows always inherit their own department server-side, so we
      // don't even bother resolving/validating it for them).
      const deptIdx = hasHeader ? header.indexOf("department") : 3;
      const validRoleValues = roleOptions.map((o) => o.value);

      const rows: CsvRow[] = dataRows.map((cols) => {
        const name = (cols[nameIdx] || "").trim();
        const email = (cols[emailIdx] || "").trim();
        const rawRole = (cols[roleIdx] || "").trim();
        const role = rawRole.toLowerCase().replace(/\s+/g, "_");
        const rawDepartment = deptIdx >= 0 ? (cols[deptIdx] || "").trim() : "";
        let error: string | undefined;
        let departmentId: string | null = null;
        if (!name) error = "Missing name";
        else if (!EMAIL_RE.test(email)) error = "Invalid email";
        else if (!validRoleValues.includes(role))
          error = `Role must be one of: ${validRoleValues.join(", ")}`;
        else if (isOrgAdmin && rawDepartment) {
          const match = departments.find(
            (d) => d.name.toLowerCase() === rawDepartment.toLowerCase(),
          );
          if (!match) error = `Unknown department: "${rawDepartment}"`;
          else departmentId = match.id;
        }
        return { name, email, role, rawRole, rawDepartment, departmentId, valid: !error, error };
      });

      setCsvFileName(asset.name || "uploaded.csv");
      setCsvRows(rows);
    } catch (e: any) {
      notify("Error", e?.message || "Could not read that CSV file");
    } finally {
      setCsvBusy(false);
    }
  };

  const handleCsvCreate = () => {
    const validRows = csvRows
      .filter((r) => r.valid)
      .map((r) => ({
        id: r.email,
        name: r.name,
        email: r.email,
        role: r.role,
        department_id: r.departmentId,
      }));
    if (validRows.length === 0) {
      notify(
        "No valid rows",
        "Fix the errors in your CSV and upload it again.",
      );
      return;
    }
    handleBulkCreate(validRows);
  };

  const addBulkRow = () => {
    setBulkRows((rows) => [
      ...rows,
      { id: Date.now().toString(), name: "", email: "", role: defaultRole },
    ]);
  };

  const removeBulkRow = (id: string) => {
    setBulkRows((rows) =>
      rows.length > 1 ? rows.filter((r) => r.id !== id) : rows,
    );
  };

  const updateBulkRow = (id: string, patch: Partial<BulkRow>) => {
    setBulkRows((rows) =>
      rows.map((r) => (r.id === id ? { ...r, ...patch } : r)),
    );
  };

  const handleBulkCreate = async (rowsOverride?: BulkRow[]) => {
    const rows = rowsOverride || bulkRows;
    const invalidRow = rows.find(
      (r) => !r.name.trim() || !EMAIL_RE.test(r.email.trim()),
    );
    if (invalidRow) {
      notify("Error", "Every row needs a name and a valid email");
      return;
    }
    if (isSuperAdmin && !selectedOrgId) {
      notify("Error", "Pick an organization first");
      return;
    }
    setBulkCreating(true);
    const results: BulkResult[] = [];
    for (const row of rows) {
      const password = generatePassword();
      try {
        const payload: any = {
          name: row.name.trim(),
          email: row.email.trim(),
          password,
          role: row.role,
        };
        if (isSuperAdmin) payload.org_id = selectedOrgId;
        if (isOrgAdmin) {
          const rowDeptId = row.department_id || selectedDepartmentId;
          if (rowDeptId) payload.department_id = rowDeptId;
        }
        const resp = await api.post("/users", payload);
        results.push({
          name: row.name.trim(),
          email: row.email.trim(),
          password,
          success: true,
          emailSent: !!resp.data?.email_sent,
        });
      } catch (error: any) {
        results.push({
          name: row.name.trim(),
          email: row.email.trim(),
          password: "",
          success: false,
          error: error.response?.data?.detail || "Failed to create",
        });
      }
    }
    setBulkCreating(false);
    setShowCreateModal(false);
    setBulkResults(results);
    setCsvRows([]);
    setCsvFileName("");
    loadUsers();
  };

  const copyToClipboard = async (text: string) => {
    await Clipboard.setStringAsync(text);
  };

  // Edit modal state
  const [showEditModal, setShowEditModal] = useState(false);
  const [editingUser, setEditingUser] = useState<any>(null);
  const [editForm, setEditForm] = useState({
    name: "",
    email: "",
    role: "",
    password: "",
    departmentId: "" as string | null,
  });
  const [showEditDeptPicker, setShowEditDeptPicker] = useState(false);
  const [updating, setUpdating] = useState(false);

  const loadUsers = useCallback(async () => {
    if (!user) return;
    try {
      const params: any = {};
      if (filterRole !== "all") params.role = filterRole;
      const response = await api.get("/users", { params });
      setUsers(response.data);
      setLoadError(null);
    } catch (error: any) {
      setLoadError(loadErrorText(error));
      if (error?.response?.status !== 401 && error?.response?.status !== 403) {
        console.error("Failed to load users:", error);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [filterRole, user]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  // Onboarding tracking for the Single/Multiple/CSV Add User flow — those
  // paths set a password immediately, so "onboarded" means "has actually
  // logged in" (first_login_at set by the backend on successful login),
  // not a separate invite/token state.
  const [onboardingFilter, setOnboardingFilter] = useState<"all" | "pending">(
    "all",
  );
  const [resendingId, setResendingId] = useState<string | null>(null);

  const handleResendCredentials = (userId: string, name: string) => {
    Alert.alert(
      "Resend Credentials",
      `Generate a new password for ${name} and email it to them?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Resend",
          onPress: async () => {
            setResendingId(userId);
            try {
              const resp = await api.post(
                `/users/${userId}/resend-credentials`,
              );
              notify(
                "Success",
                resp.data?.email_sent
                  ? "New credentials have been emailed."
                  : "Password reset, but the email could not be sent — share it manually.",
              );
            } catch (error: any) {
              notify(
                "Error",
                error.response?.data?.detail || "Failed to resend credentials",
              );
            } finally {
              setResendingId(null);
            }
          },
        },
      ],
    );
  };

  const onRefresh = () => {
    setRefreshing(true);
    loadUsers();
  };

  const handleCreateUser = async () => {
    if (
      !newUser.name.trim() ||
      !newUser.email.trim() ||
      !newUser.password.trim()
    ) {
      notify("Error", "Please fill in all fields");
      return;
    }
    if (isSuperAdmin && !selectedOrgId) {
      notify("Error", "Pick an organization first");
      return;
    }
    setCreating(true);
    try {
      const payload: any = { ...newUser };
      if (isSuperAdmin) payload.org_id = selectedOrgId;
      if (isOrgAdmin && selectedDepartmentId) payload.department_id = selectedDepartmentId;
      const resp = await api.post("/users", payload);
      notify(
        "Success",
        resp.data?.email_sent
          ? "User created. Login credentials have been emailed to them."
          : "User created, but the credentials email could not be sent — share the password manually.",
      );
      setShowCreateModal(false);
      setNewUser({ name: "", email: "", password: "", role: defaultRole });
      loadUsers();
    } catch (error: any) {
      notify(
        "Error",
        error.response?.data?.detail || "Failed to create user",
      );
    } finally {
      setCreating(false);
    }
  };

  const openEditModal = (u: any) => {
    setEditingUser(u);
    setEditForm({
      name: u.name,
      email: u.email || "",
      role: u.role,
      password: "",
      departmentId: u.department_id || null,
    });
    setShowEditModal(true);
  };

  const handleUpdateUser = async () => {
    if (!editingUser) return;
    const payload: any = {};
    if (editForm.name.trim() && editForm.name.trim() !== editingUser.name) {
      payload.name = editForm.name.trim();
    }
    const newEmail = editForm.email.trim().toLowerCase();
    if (newEmail && newEmail !== (editingUser.email || "").trim().toLowerCase()) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) {
        notify("Invalid Email", "Please enter a valid email address.");
        return;
      }
      payload.email = newEmail;
    }
    if (editForm.role && editForm.role !== editingUser.role) {
      payload.role = editForm.role;
    }
    if (editForm.password.trim()) {
      payload.password = editForm.password.trim();
    }
    if (
      isOrgAdmin &&
      (editForm.departmentId || null) !== (editingUser.department_id || null)
    ) {
      payload.department_id = editForm.departmentId || "";
    }
    if (Object.keys(payload).length === 0) {
      notify("No Changes", "No fields were modified");
      return;
    }
    setUpdating(true);
    try {
      await api.put(`/users/${editingUser.id}`, payload);
      notify("Success", "User updated successfully");
      setShowEditModal(false);
      setEditingUser(null);
      loadUsers();
    } catch (error: any) {
      notify(
        "Error",
        error.response?.data?.detail || "Failed to update user",
      );
    } finally {
      setUpdating(false);
    }
  };

  const restoreUser = async (item: any) => {
    try {
      await api.put(`/organizations/users/${item.id}/enable`);
      notify("Access restored", `${item.name} can sign in again. Cases that were handed over stay with their new team.`);
      loadUsers();
    } catch (error: any) {
      notify("Error", error.response?.data?.detail || "Failed to restore access");
    }
  };

  const handleDeleteUser = (userId: string, userName: string) => {
    Alert.alert("Delete User", `Are you sure you want to delete ${userName}?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          try {
            await api.delete(`/users/${userId}`);
            notify("Success", "User deleted");
            loadUsers();
          } catch (error: any) {
            notify(
              "Error",
              error.response?.data?.detail || "Failed to delete user",
            );
          }
        },
      },
    ]);
  };

  const isAdmin =
    user?.role === "administrator" ||
    user?.role === "implant_incharge" ||
    user?.role === "super_admin";

  if (!isAdmin) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.headerBar}>
          <BackButton />
          <Text accessibilityRole="header" style={styles.headerTitle}>User Management</Text>
        </View>
        <View style={styles.accessDenied}>
          <Ionicons name="lock-closed" size={48} color={THEME.colors.iconMuted} />
          <Text style={styles.accessDeniedText}>Access Restricted</Text>
          <Text style={styles.accessDeniedSubtext}>
            {term("Only administrators and implant incharge can manage users")}
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  // "Last seen" — server stores UTC; always shown in IST (see utils/istTime).
  const formatRelative = (iso?: string | null) => formatISTRelative(iso);
  const formatTime = (iso?: string | null) => {
    const t = formatISTTime(iso);
    return t ? `${t} IST` : "";
  };

  const renderUser = ({ item }: any) => {
    const onboarded = !!item.first_login_at;

    const getRoleIcon = (r: string): any => {
      switch (r) {
        case "student":
          return "school-outline";
        case "supervisor":
          return "people-outline";
        case "implant_incharge":
          return "trophy-outline";
        case "administrator":
          return "shield-checkmark-outline";
        case "nurse":
          return "medkit-outline";
        default:
          return "person-outline";
      }
    };

    const getRoleBadgeStyles = (r: string) => {
      switch (r) {
        case "administrator":
          return { bg: THEME.colors.purpleLight, border: THEME.colors.purpleBorder, text: THEME.colors.purple };
        case "supervisor":
          return { bg: THEME.colors.primaryLight, border: THEME.colors.primaryBorder, text: THEME.colors.primary };
        case "student":
          return { bg: THEME.colors.primaryLight, border: THEME.colors.primaryBorder, text: THEME.colors.primary };
        case "implant_incharge":
          return { bg: THEME.colors.warningLight, border: THEME.colors.warningBorder, text: THEME.colors.warning };
        case "nurse":
          return { bg: THEME.colors.pinkLight, border: THEME.colors.pinkBorder, text: THEME.colors.pink };
        default:
          return { bg: THEME.colors.surfaceMuted, border: THEME.colors.borderStrong, text: THEME.colors.textSecondary };
      }
    };

    const badgeStyles = getRoleBadgeStyles(item.role);
    const roleIconName = getRoleIcon(item.role);

    // Last real activity (stamped on any signed-in request); falls back to the
    // last password login for users who haven't opened the app since.
    const lastSeen = item.last_active_at || item.last_login_at;
    const relativeTime = formatRelative(lastSeen);
    const timeOfDay = formatTime(lastSeen);

    return (
      <TouchableOpacity accessibilityRole={CARD_ROLE}
        style={styles.userCard}
        onPress={() => openEditModal(item)}
      >
        <View style={styles.userRow}>
          {/* Avatar container with light dynamic background card */}
          <View
            style={[styles.avatarCardBg, { backgroundColor: badgeStyles.bg }]}
          >
            {item.profile_photo ? (
              <View
                style={[styles.avatarRing, { borderColor: badgeStyles.text }]}
              >
                <Image
                  source={{ uri: item.profile_photo }}
                  style={styles.userAvatarImage}
                />
              </View>
            ) : (
              <View
                style={[
                  styles.userAvatarFallback,
                  {
                    backgroundColor: ROLE_COLORS[item.role] || THEME.colors.textMuted,
                    borderColor: THEME.colors.surface,
                    borderWidth: 2,
                  },
                ]}
              >
                <Text style={styles.avatarText}>
                  {item.name
                    ?.split(" ")
                    .map((n: string) => n[0])
                    .join("")
                    .toUpperCase()
                    .slice(0, 2)}
                </Text>
              </View>
            )}
            {/* Status dot overlay */}
            <View
              style={[
                styles.avatarStatusDot,
                { backgroundColor: onboarded ? THEME.colors.success : THEME.colors.iconMuted },
              ]}
            />
          </View>

          <View style={styles.userInfo}>
            <Text style={styles.userName}>{item.name}</Text>

            {/* Role Badge pill */}
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 4, alignItems: "center" }}>
              <View
                style={[
                  styles.roleBadge,
                  {
                    backgroundColor: badgeStyles.bg,
                    borderColor: badgeStyles.border,
                  },
                ]}
              >
                <Ionicons
                  name={roleIconName}
                  size={11}
                  color={badgeStyles.text}
                />
                <Text style={[styles.roleText, { color: badgeStyles.text }]}>
                  {ROLE_DISPLAY[item.role] || item.role}
                </Text>
              </View>
              {departmentName(item.department_id) && (
                <View style={styles.deptBadge} data-testid={`user-dept-${item.id}`}>
                  <Ionicons name="business-outline" size={11} color={THEME.colors.textSecondary} />
                  <Text style={styles.deptBadgeText} numberOfLines={1}>
                    {departmentName(item.department_id)}
                  </Text>
                </View>
              )}
              {item.is_admin && (
                <View style={styles.adminBadge} data-testid={`user-admin-${item.id}`}>
                  <Ionicons name="star" size={11} color={THEME.colors.gold} />
                  <Text style={styles.adminBadgeText}>Org Admin</Text>
                </View>
              )}
            </View>

            {/* Email with envelope icon */}
            <View style={styles.emailRow}>
              <Ionicons
                name="mail-outline"
                size={13}
                color={THEME.colors.textMuted}
                style={{ marginRight: 6 }}
              />
              <Text style={styles.userEmail} numberOfLines={1}>
                {item.email}
              </Text>
            </View>

            {/* Onboarding tag and bullet */}
            <View style={styles.onboardStatusRow}>
              <View
                style={[
                  styles.statusTag,
                  { backgroundColor: item.disabled ? THEME.colors.dangerLight : onboarded ? THEME.colors.successLight : THEME.colors.surfaceMuted },
                ]}
              >
                <Text
                  style={[
                    styles.statusTagText,
                    { color: item.disabled ? THEME.colors.danger : onboarded ? THEME.colors.success : THEME.colors.textSecondary },
                  ]}
                >
                  {item.left_at ? "Left" : item.disabled ? "Disabled" : onboarded ? "Active" : "Inactive"}
                </Text>
              </View>
              <Text style={styles.statusBullet}>•</Text>
              <Text style={styles.statusTimeText} numberOfLines={1}>
                {onboarded
                  ? `Seen ${relativeTime}${timeOfDay ? `, ${timeOfDay}` : ""}`
                  : `Last seen ${relativeTime || "never"}`}
              </Text>
            </View>
          </View>

          {/* Right action column with single three-dots circular button */}
          <View style={styles.actionColumn}>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="More options"
              style={[styles.circleActionBtn, { borderColor: THEME.colors.border }]}
              onPress={(e) => {
                e.stopPropagation();
                const { pageX, pageY } = e.nativeEvent;
                setOptionsMenuPosition({ x: pageX, y: pageY });
                setSelectedUserForOptions(item);
              }}
              data-testid={`user-options-${item.id}`}
            >
              <Ionicons name="ellipsis-vertical" size={18} color={THEME.colors.textSecondary} />
            </TouchableOpacity>
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  const pendingOnboardCount = users.filter((u) => !u.first_login_at).length;
  const displayedUsers = (() => {
    let filtered = users;
    if (onboardingFilter === "pending") {
      filtered = filtered.filter((u) => !u.first_login_at);
    }
    if (filterDepartment === "none") {
      filtered = filtered.filter((u) => !u.department_id);
    } else if (filterDepartment !== "all") {
      filtered = filtered.filter((u) => u.department_id === filterDepartment);
    }
    if (searchQuery.trim().length > 0) {
      const q = searchQuery.toLowerCase();
      filtered = filtered.filter(
        (u) =>
          u.name?.toLowerCase().includes(q) ||
          u.email?.toLowerCase().includes(q) ||
          (ROLE_DISPLAY[u.role] || u.role)?.toLowerCase().includes(q),
      );
    }
    const sorted = [...filtered];
    if (sortBy === "name") {
      sorted.sort((a, b) => (a.name || "").localeCompare(b.name || ""));
    } else if (sortBy === "role") {
      sorted.sort((a, b) => (a.role || "").localeCompare(b.role || ""));
    } else {
      sorted.sort(
        (a, b) =>
          new Date(b.created_at || 0).getTime() -
          new Date(a.created_at || 0).getTime(),
      );
    }
    return sorted;
  })();

  const filters = effectiveOrgType === "clinic" ? [
    { key: "all", label: "All" },
    { key: "chief_dentist", label: "Chief Dentists" },
    { key: "dentist", label: "Dentists" },
    { key: "dental_assistant", label: "Dental Assistants" },
    { key: "administrator", label: "Admins" },
  ] : [
    { key: "all", label: "All" },
    { key: "student", label: term("Students") },
    { key: "supervisor", label: term("Supervisors") },
    { key: "implant_incharge", label: term("Incharge") },
    { key: "nurse", label: term("Nurses") },
    { key: "administrator", label: "Admins" },
  ];

  const renderRoleSelector = (
    selectedRole: string,
    onSelect: (role: string) => void,
  ) => (
    <View style={styles.roleSelector}>
      {roleOptions.map((option) => (
        <TouchableOpacity accessibilityRole="button"
          key={option.value}
          style={[
            styles.roleOption,
            selectedRole === option.value && {
              backgroundColor: ROLE_COLORS[option.value] || THEME.colors.primary,
              borderColor: ROLE_COLORS[option.value] || THEME.colors.primary,
            },
          ]}
          onPress={() => onSelect(option.value)}
          data-testid={`role-option-${option.value}`}
        >
          <Text
            style={[
              styles.roleOptionText,
              selectedRole === option.value && styles.roleOptionTextActive,
            ]}
          >
            {option.label}
          </Text>
        </TouchableOpacity>
      ))}
    </View>
  );

  const renderOrgHeader = () => {
    if (!myOrg) return null;
    return (
      <View style={styles.orgHeaderCard} data-testid="org-banner">
        {myOrg.logo ? (
          <Image source={{ uri: myOrg.logo }} style={styles.orgLogo} />
        ) : (
          <View style={[styles.orgLogo, styles.orgLogoPlaceholder]}>
            <Ionicons
              name={myOrg.org_type === "clinic" ? "medkit" : "school"}
              size={24}
              color={THEME.colors.primary}
            />
          </View>
        )}
        <View style={{ flex: 1, marginLeft: 12, marginRight: 8 }}>
          <Text style={styles.orgName}>{myOrg.name}</Text>
          <Text style={styles.orgMeta}>
            {myOrg.org_type === "clinic" ? "Dental Clinic" : term("Dental College")}
            {myOrg.org_type === "college" && myOrg.state
              ? `  •  ${myOrg.state}`
              : ""}
            {myOrg.org_type === "clinic" && myOrg.registration_number
              ? `  •  Reg. ${myOrg.registration_number}`
              : ""}
          </Text>
          {!isOrgAdmin && myDepartmentId && departmentName(myDepartmentId) && (
            <Text style={styles.orgMetaDept} data-testid="my-department-label">
              Managing: {departmentName(myDepartmentId)}
            </Text>
          )}
        </View>
        {isOrgAdmin && !isClinic() && (
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={term("Departments and units")}
            style={styles.headerSettingsBtn}
            onPress={() => router.push('/admin/departments' as any)}
            data-testid="org-departments-btn"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name="business-outline" size={18} color={THEME.colors.primary} />
          </TouchableOpacity>
        )}
        {isIncharge && (
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Settings"
            style={styles.headerSettingsBtn}
            onPress={() => router.push('/admin/scheduling-settings')}
            data-testid="org-settings-btn"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name="settings-outline" size={18} color={THEME.colors.primary} />
          </TouchableOpacity>
        )}
      </View>
    );
  };

  const renderTabCards = () => {
    return (
      <View style={styles.tabCardsContainer}>
        <TouchableOpacity accessibilityRole="button"
          style={[
            styles.tabCard,
            onboardingFilter === "all" && styles.tabCardActiveBlue,
          ]}
          onPress={() => setOnboardingFilter("all")}
          data-testid="onboarding-filter-all"
        >
          <View style={{ flexDirection: "row", alignItems: "center", flex: 1 }}>
            <View
              style={[
                styles.tabIconBg,
                onboardingFilter === "all"
                  ? styles.tabIconBgActiveBlue
                  : styles.tabIconBgInactive,
              ]}
            >
              <Ionicons
                name="people-outline"
                size={20}
                color={onboardingFilter === "all" ? THEME.colors.primary : THEME.colors.textMuted}
              />
            </View>
            <View style={{ marginLeft: 10, flex: 1 }}>
              <Text
                style={[
                  styles.tabCardLabel,
                  { color: onboardingFilter === "all" ? THEME.colors.primary : THEME.colors.textMuted },
                ]}
              >
                All Users
              </Text>
              <Text style={styles.tabCardCount}>{users.length}</Text>
            </View>
          </View>
        </TouchableOpacity>

        <TouchableOpacity accessibilityRole="button"
          style={[
            styles.tabCard,
            onboardingFilter === "pending" && styles.tabCardActiveOrange,
          ]}
          onPress={() => setOnboardingFilter("pending")}
          data-testid="onboarding-filter-pending"
        >
          <View style={{ flexDirection: "row", alignItems: "center", flex: 1 }}>
            <View
              style={[
                styles.tabIconBg,
                onboardingFilter === "pending"
                  ? styles.tabIconBgActiveOrange
                  : styles.tabIconBgInactive,
              ]}
            >
              <Ionicons
                name="hourglass-outline"
                size={18}
                color={onboardingFilter === "pending" ? THEME.colors.warning : THEME.colors.textMuted}
              />
            </View>
            <View style={{ marginLeft: 10, flex: 1 }}>
              <Text
                style={[
                  styles.tabCardLabel,
                  {
                    color:
                      onboardingFilter === "pending" ? THEME.colors.warning : THEME.colors.textMuted,
                  },
                ]}
              >
                Pending Onboarding
              </Text>
              <Text style={styles.tabCardCount}>{pendingOnboardCount}</Text>
            </View>
          </View>
        </TouchableOpacity>
      </View>
    );
  };

  const renderStickyControls = () => {
    const getFilterLabel = (key: string, label: string) => {
      let count = 0;
      if (key === "all") {
        count = users.length;
      } else {
        count = users.filter((u) => u.role === key).length;
      }
      return `${label} (${count})`;
    };

    return (
      <View style={styles.stickyControlsContainer}>
        {/* Horizontal filter chips */}
        <View style={styles.filterContainer}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterScroll}
          >
            {filters.map((item) => {
              const isSelected = filterRole === item.key;
              return (
                <TouchableOpacity accessibilityRole="button"
                  key={item.key}
                  style={[
                    styles.filterChip,
                    isSelected && styles.filterChipActive,
                  ]}
                  onPress={() => setFilterRole(item.key)}
                  data-testid={`filter-${item.key}`}
                >
                  <Text
                    style={[
                      styles.filterChipText,
                      isSelected && styles.filterChipTextActive,
                    ]}
                  >
                    {getFilterLabel(item.key, item.label)}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>

        {/* Department filter chips — only when the org actually has departments */}
        {departments.length > 0 && (
          <View style={styles.filterContainer}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filterScroll}
            >
              {[{ key: "all", label: "All Depts" }, { key: "none", label: "Org-wide" }, ...departments.map((d) => ({ key: d.id, label: d.name }))].map((item) => {
                const isSelected = filterDepartment === item.key;
                return (
                  <TouchableOpacity accessibilityRole="button"
                    key={item.key}
                    style={[
                      styles.filterChip,
                      isSelected && styles.filterChipActive,
                    ]}
                    onPress={() => setFilterDepartment(item.key)}
                    data-testid={`dept-filter-${item.key}`}
                  >
                    <Text
                      style={[
                        styles.filterChipText,
                        isSelected && styles.filterChipTextActive,
                      ]}
                    >
                      {item.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        )}

        {/* Search and Sort row */}
        <View style={styles.searchSortRow}>
          <View style={styles.searchContainer}>
            <Ionicons
              name="search-outline"
              size={16}
              color={THEME.colors.textMuted}
              style={{ marginRight: 8 }}
            />
            <TextInput accessibilityLabel="Search by name, email or role"
              style={styles.searchInput}
              placeholder="Search by name, email or role..."
              placeholderTextColor={THEME.colors.placeholder}
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
          </View>
          <TouchableOpacity accessibilityRole="button"
            style={styles.sortBtn}
            onPress={() => setShowSortModal(true)}
          >
            <Ionicons
              name="options-outline"
              size={14}
              color={THEME.colors.textSecondary}
              style={{ marginRight: 4 }}
            />
            <Text style={styles.sortText}>
              {sortBy === "name"
                ? "Sort: Name (A-Z)"
                : sortBy === "role"
                  ? "Sort: Role"
                  : "Sort: Recently Added"}
            </Text>
            <Ionicons
              name="chevron-down"
              size={12}
              color={THEME.colors.textSecondary}
              style={{ marginLeft: 4 }}
            />
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.headerBar}>
        <BackButton />
        <Text accessibilityRole="header" style={styles.headerTitle}>User Management</Text>
      </View>
      {loading ? (
        <ListSkeleton />
      ) : (
        <FlatList
          data={[
            { id: "header-org", type: "org" },
            { id: "header-tabs", type: "tabs" },
            { id: "header-sticky", type: "sticky-controls" },
            { id: "header-summary", type: "summary" },
            ...displayedUsers.map((u) => ({ ...u, type: "user" })),
          ]}
          renderItem={({ item }: any) => {
            if (item.type === "org") return renderOrgHeader();
            if (item.type === "tabs") return renderTabCards();
            if (item.type === "sticky-controls") return renderStickyControls();
            if (item.type === "summary") {
              return (
                <View style={styles.summaryLabelRow}>
                  <Text
                    style={styles.summaryCountText}
                    data-testid="user-count"
                  >
                    {displayedUsers.length} user
                    {displayedUsers.length !== 1 ? "s" : ""} found
                  </Text>
                </View>
              );
            }
            return renderUser({ item });
          }}
          keyExtractor={(item) => item.id}
          stickyHeaderIndices={[2]}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
          }
          contentContainerStyle={styles.listContent}
          ListFooterComponent={
            displayedUsers.length > 0 ? null : loadError && users.length === 0 ? (
              <ErrorState message={loadError} onRetry={() => { setLoading(true); loadUsers(); }} />
            ) : (
              <EmptyState
                icon={onboardingFilter === "pending" ? "checkmark-done-outline" : "people-outline"}
                title={onboardingFilter === "pending" ? "Everyone has logged in, nothing pending" : "No users found"}
              />
            )
          }
        />
      )}

      {/* User Options Dropdown Modal */}
      <Modal
        visible={!!selectedUserForOptions && !!optionsMenuPosition}
        transparent
        animationType="fade"
        onRequestClose={() => {
          setSelectedUserForOptions(null);
          setOptionsMenuPosition(null);
        }}
      >
<ToastHost />
        <TouchableOpacity accessible={false}
          style={styles.popoverOverlayInvisible}
          activeOpacity={1}
          onPress={() => {
            setSelectedUserForOptions(null);
            setOptionsMenuPosition(null);
          }}
        >
          <View
            style={[
              styles.popoverCardAnchor,
              { top: (optionsMenuPosition?.y || 0) + 12 },
            ]}
          >
            <TouchableOpacity accessibilityRole="button"
              style={styles.popoverRow}
              onPress={() => {
                const item = selectedUserForOptions;
                setSelectedUserForOptions(null);
                setOptionsMenuPosition(null);
                openEditModal(item);
              }}
            >
              <Ionicons
                name="create-outline"
                size={18}
                color={THEME.colors.primary}
                style={{ marginRight: 12 }}
              />
              <Text style={styles.popoverRowText}>Edit</Text>
            </TouchableOpacity>

            {!selectedUserForOptions?.first_login_at && (
              <TouchableOpacity accessibilityRole="button"
                style={styles.popoverRow}
                onPress={() => {
                  const item = selectedUserForOptions;
                  setSelectedUserForOptions(null);
                  setOptionsMenuPosition(null);
                  handleResendCredentials(item.id, item.name);
                }}
              >
                <Ionicons
                  name="mail-outline"
                  size={18}
                  color={THEME.colors.primary}
                  style={{ marginRight: 12 }}
                />
                <Text style={styles.popoverRowText}>Resend Credentials</Text>
              </TouchableOpacity>
            )}

            {selectedUserForOptions?.id !== user?.id && !selectedUserForOptions?.is_admin && (
              <TouchableOpacity accessibilityRole="button"
                style={styles.popoverRow}
                testID="user-mark-left"
                onPress={() => {
                  const item = selectedUserForOptions;
                  setSelectedUserForOptions(null);
                  setOptionsMenuPosition(null);
                  if (item.disabled) restoreUser(item);
                  else router.push(`/admin/mark-left?id=${item.id}` as any);
                }}
              >
                <Ionicons
                  name={selectedUserForOptions?.disabled ? "refresh-outline" : "exit-outline"}
                  size={18}
                  color={THEME.colors.primary}
                  style={{ marginRight: 12 }}
                />
                <Text style={styles.popoverRowText}>{selectedUserForOptions?.disabled ? "Restore access" : "Mark as left"}</Text>
              </TouchableOpacity>
            )}

            {selectedUserForOptions?.id !== user?.id && (
              <TouchableOpacity accessibilityRole="button"
                style={[styles.popoverRow, { borderBottomWidth: 0 }]}
                onPress={() => {
                  const item = selectedUserForOptions;
                  setSelectedUserForOptions(null);
                  setOptionsMenuPosition(null);
                  handleDeleteUser(item.id, item.name);
                }}
              >
                <Ionicons
                  name="trash-outline"
                  size={18}
                  color={THEME.colors.danger}
                  style={{ marginRight: 12 }}
                />
                <Text style={[styles.popoverRowText, { color: THEME.colors.danger }]}>
                  Delete
                </Text>
              </TouchableOpacity>
            )}
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Create User FAB */}
      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Add user"
        style={styles.fab}
        onPress={openCreateModal}
        data-testid="create-user-fab"
      >
        <Ionicons name="person-add" size={24} color={THEME.colors.textInverse} />
      </TouchableOpacity>

      {/* Sort Options Bottom Sheet Modal */}
      <Modal
        visible={showSortModal}
        animationType="slide"
        transparent
        onRequestClose={() => setShowSortModal(false)}
      >
<ToastHost />
        <TouchableOpacity accessible={false}
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setShowSortModal(false)}
        >
          <TouchableOpacity accessible={false} style={styles.sortModalContent} activeOpacity={1}>
            <View style={styles.sortModalHeader}>
              <Text style={styles.sortModalTitle}>Sort Users</Text>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Clear" onPress={() => setShowSortModal(false)}>
                <Ionicons name="close-circle" size={24} color={THEME.colors.iconMuted} />
              </TouchableOpacity>
            </View>

            <View style={{ gap: 8, marginTop: 8 }}>
              {[
                { key: "role", label: "User Role", icon: "people-outline" },
                {
                  key: "recent",
                  label: "Recently Added",
                  icon: "time-outline",
                },
                { key: "name", label: "Name (A-Z)", icon: "text-outline" },
              ].map((opt) => {
                const isSelected = sortBy === opt.key;
                return (
                  <TouchableOpacity accessibilityRole="button"
                    key={opt.key}
                    style={[
                      styles.sortOptionRow,
                      isSelected && styles.sortOptionRowActive,
                    ]}
                    onPress={() => {
                      setSortBy(opt.key as any);
                      setShowSortModal(false);
                    }}
                  >
                    <View
                      style={{ flexDirection: "row", alignItems: "center" }}
                    >
                      <Ionicons
                        name={opt.icon as any}
                        size={20}
                        color={isSelected ? THEME.colors.primary : THEME.colors.textMuted}
                        style={{ marginRight: 12 }}
                      />
                      <Text
                        style={[
                          styles.sortOptionLabel,
                          isSelected && styles.sortOptionLabelActive,
                        ]}
                      >
                        {opt.label}
                      </Text>
                    </View>
                    {isSelected && (
                      <Ionicons
                        name="checkmark-circle"
                        size={20}
                        color={THEME.colors.primary}
                      />
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      {/* Create User Modal */}
      <Modal visible={showCreateModal} animationType="slide" transparent>
<ToastHost />
        {/* Keyboard-aware sheet: on Android edge-to-edge (SDK 54) the window
            no longer resizes, so the keyboard would cover the lower inputs. */}
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View style={styles.modalContent} data-testid="create-user-modal">
            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              <View style={styles.modalHeader}>
                <Text accessibilityRole="header" style={styles.modalTitle}>Create New User</Text>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close"
                  onPress={() => setShowCreateModal(false)}
                  data-testid="close-create-modal-btn"
                >
                  <Ionicons name="close" size={24} color={THEME.colors.textSecondary} />
                </TouchableOpacity>
              </View>

              {isSuperAdmin && (
                <>
                  <Text style={styles.inputLabel}>Organization</Text>
                  <TouchableOpacity accessibilityRole="button"
                    style={styles.orgPickerBtn}
                    onPress={() => { setShowCreateModal(false); setShowOrgPicker(true); }}
                    data-testid="org-picker-btn"
                  >
                    {selectedOrg ? (
                      <View style={{ flex: 1 }}>
                        <Text style={styles.orgPickerName} numberOfLines={1}>
                          {selectedOrg.name}
                        </Text>
                        <Text style={styles.orgPickerType}>
                          {selectedOrg.org_type === "clinic"
                            ? "Clinic"
                            : term("College")}
                        </Text>
                      </View>
                    ) : (
                      <Text style={styles.orgPickerPlaceholder}>
                        Select an organization…
                      </Text>
                    )}
                    <Ionicons name="chevron-down" size={18} color={THEME.colors.textSecondary} />
                  </TouchableOpacity>
                </>
              )}

              {isOrgAdmin && departments.length > 0 && (
                <>
                  <Text style={styles.inputLabel}>{term("Department (optional)")}</Text>
                  <TouchableOpacity accessibilityRole="button"
                    style={styles.orgPickerBtn}
                    onPress={() => { setShowCreateModal(false); setShowDeptPicker(true); }}
                    data-testid="dept-picker-btn"
                  >
                    <Text
                      style={
                        selectedDepartmentId
                          ? styles.orgPickerName
                          : styles.orgPickerPlaceholder
                      }
                    >
                      {selectedDepartmentId
                        ? departmentName(selectedDepartmentId)
                        : term("Org-wide (no department)")}
                    </Text>
                    <Ionicons name="chevron-down" size={18} color={THEME.colors.textSecondary} />
                  </TouchableOpacity>
                </>
              )}

              {!isOrgAdmin && myDepartmentId && (
                <View style={styles.deptInheritHint} data-testid="dept-inherit-hint">
                  <Ionicons name="business-outline" size={14} color={THEME.colors.textSecondary} />
                  <Text style={styles.deptInheritHintText}>
                    {term("Will be added to your department")}
                    {departmentName(myDepartmentId)
                      ? `: ${departmentName(myDepartmentId)}`
                      : ""}
                  </Text>
                </View>
              )}

              <View style={styles.modeToggle}>
                <TouchableOpacity accessibilityRole="button"
                  style={[
                    styles.modeToggleBtn,
                    createMode === "single" && styles.modeToggleBtnActive,
                  ]}
                  onPress={() => setCreateMode("single")}
                  data-testid="create-mode-single"
                >
                  <Text
                    style={[
                      styles.modeToggleText,
                      createMode === "single" && styles.modeToggleTextActive,
                    ]}
                  >
                    Single User
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity accessibilityRole="button"
                  style={[
                    styles.modeToggleBtn,
                    createMode === "multiple" && styles.modeToggleBtnActive,
                  ]}
                  onPress={() => setCreateMode("multiple")}
                  data-testid="create-mode-multiple"
                >
                  <Text
                    style={[
                      styles.modeToggleText,
                      createMode === "multiple" && styles.modeToggleTextActive,
                    ]}
                  >
                    Multiple
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity accessibilityRole="button"
                  style={[
                    styles.modeToggleBtn,
                    createMode === "csv" && styles.modeToggleBtnActive,
                  ]}
                  onPress={() => setCreateMode("csv")}
                  data-testid="create-mode-csv"
                >
                  <Text
                    style={[
                      styles.modeToggleText,
                      createMode === "csv" && styles.modeToggleTextActive,
                    ]}
                  >
                    CSV Upload
                  </Text>
                </TouchableOpacity>
              </View>

              {createMode === "single" ? (
                <>
                  <Text style={styles.inputLabel}>Full Name</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="Dr. John Doe"
                    placeholderTextColor={THEME.colors.placeholder}
                    value={newUser.name}
                    onChangeText={(text) =>
                      setNewUser({ ...newUser, name: text })
                    }
                    data-testid="input-name"
                  />

                  <Text style={styles.inputLabel}>Email</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="john.doe@dental.edu"
                    placeholderTextColor={THEME.colors.placeholder}
                    value={newUser.email}
                    onChangeText={(text) =>
                      setNewUser({ ...newUser, email: text })
                    }
                    keyboardType="email-address"
                    autoCapitalize="none"
                    data-testid="input-email"
                  />

                  <Text style={styles.inputLabel}>Password</Text>
                  <TextInput accessibilityLabel="New password"
                    style={styles.input}
                    placeholder="Enter password"
                    placeholderTextColor={THEME.colors.placeholder}
                    value={newUser.password}
                    onChangeText={(text) =>
                      setNewUser({ ...newUser, password: text })
                    }
                    secureTextEntry
                    data-testid="input-password"
                  />

                  <Text style={styles.inputLabel}>Role</Text>
                  {renderRoleSelector(newUser.role, (role) =>
                    setNewUser({ ...newUser, role }),
                  )}

                  <TouchableOpacity accessibilityRole="button"
                    style={[
                      styles.createBtn,
                      (creating || (isSuperAdmin && !selectedOrgId)) &&
                        styles.btnDisabled,
                    ]}
                    onPress={handleCreateUser}
                    disabled={creating || (isSuperAdmin && !selectedOrgId)}
                    data-testid="submit-create-user"
                  >
                    {creating ? (
                      <ActivityIndicator color={THEME.colors.textInverse} />
                    ) : (
                      <Text style={styles.createBtnText}>Create User</Text>
                    )}
                  </TouchableOpacity>
                </>
              ) : createMode === "multiple" ? (
                <>
                  <Text style={styles.bulkHint}>
                    Add one row per user. Passwords are generated automatically
                    — you'll get a list to share after creating.
                  </Text>

                  {bulkRows.map((row, idx) => (
                    <View
                      key={row.id}
                      style={styles.bulkRow}
                      data-testid={`bulk-row-${idx}`}
                    >
                      <View style={styles.bulkRowHeader}>
                        <Text style={styles.bulkRowNumber}>#{idx + 1}</Text>
                        {bulkRows.length > 1 && (
                          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Delete"
                            onPress={() => removeBulkRow(row.id)}
                            data-testid={`bulk-row-remove-${idx}`}
                          >
                            <Ionicons
                              name="trash-outline"
                              size={18}
                              color={THEME.colors.danger}
                            />
                          </TouchableOpacity>
                        )}
                      </View>
                      <TextInput accessibilityLabel="Full name"
                        style={styles.input}
                        placeholder="Full name"
                        placeholderTextColor={THEME.colors.placeholder}
                        value={row.name}
                        onChangeText={(text) =>
                          updateBulkRow(row.id, { name: text })
                        }
                        data-testid={`bulk-row-name-${idx}`}
                      />
                      <TextInput accessibilityLabel="Email"
                        style={[styles.input, { marginTop: 8 }]}
                        placeholder="Email"
                        placeholderTextColor={THEME.colors.placeholder}
                        value={row.email}
                        onChangeText={(text) =>
                          updateBulkRow(row.id, { email: text })
                        }
                        keyboardType="email-address"
                        autoCapitalize="none"
                        data-testid={`bulk-row-email-${idx}`}
                      />
                      <TouchableOpacity accessibilityRole="button"
                        style={styles.bulkRolePicker}
                        onPress={() => setBulkRolePickerRowId(row.id)}
                        data-testid={`bulk-row-role-${idx}`}
                      >
                        <View
                          style={[
                            styles.roleDot,
                            {
                              backgroundColor:
                                ROLE_COLORS[row.role] || THEME.colors.textMuted,
                            },
                          ]}
                        />
                        <Text style={styles.bulkRolePickerText}>
                          {ROLE_DISPLAY[row.role] || row.role}
                        </Text>
                        <Ionicons name="chevron-down" size={16} color={THEME.colors.textSecondary} />
                      </TouchableOpacity>
                    </View>
                  ))}

                  <TouchableOpacity accessibilityRole="button"
                    style={styles.addRowBtn}
                    onPress={addBulkRow}
                    data-testid="bulk-add-row"
                  >
                    <Ionicons
                      name="add-circle-outline"
                      size={20}
                      color={THEME.colors.primary}
                    />
                    <Text style={styles.addRowBtnText}>Add Another User</Text>
                  </TouchableOpacity>

                  <TouchableOpacity accessibilityRole="button"
                    style={[
                      styles.createBtn,
                      (bulkCreating || (isSuperAdmin && !selectedOrgId)) &&
                        styles.btnDisabled,
                    ]}
                    onPress={() => handleBulkCreate()}
                    disabled={bulkCreating || (isSuperAdmin && !selectedOrgId)}
                    data-testid="submit-bulk-create"
                  >
                    {bulkCreating ? (
                      <ActivityIndicator color={THEME.colors.textInverse} />
                    ) : (
                      <Text style={styles.createBtnText}>
                        Create {bulkRows.length} User
                        {bulkRows.length !== 1 ? "s" : ""}
                      </Text>
                    )}
                  </TouchableOpacity>
                </>
              ) : (
                <>
                  <View style={styles.csvInstructions}>
                    <View style={styles.csvInstructionsRow}>
                      <Ionicons
                        name="information-circle"
                        size={16}
                        color={THEME.colors.primary}
                      />
                      <Text style={styles.csvInstructionsTitle}>
                        CSV format
                      </Text>
                    </View>
                    <Text style={styles.csvInstructionsText}>
                      Columns:{" "}
                      <Text style={styles.csvMono}>
                        name, email, role
                        {isOrgAdmin && departments.length > 0 ? term(", department") : ""}
                      </Text>{" "}
                      (header row required).{"\n"}
                      Role must be exactly one of:{" "}
                      <Text style={styles.csvMono}>
                        {roleOptions.map((o) => o.value).join(", ")}
                      </Text>
                      .{"\n"}
                      {isOrgAdmin && departments.length > 0 && (
                        <>
                          {term("Department is optional — must match an existing department name exactly, or leave blank for org-wide.")}{"\n"}
                        </>
                      )}
                      Rows that don't match are flagged below and skipped on
                      create.
                    </Text>
                  </View>

                  <View style={styles.csvActionsRow}>
                    <TouchableOpacity accessibilityRole="button"
                      style={styles.csvActionBtn}
                      onPress={downloadCsvTemplate}
                      disabled={csvBusy || (isSuperAdmin && !selectedOrgId)}
                      data-testid="csv-download-template"
                    >
                      <Ionicons
                        name="download-outline"
                        size={18}
                        color={THEME.colors.primary}
                      />
                      <Text style={styles.csvActionBtnText}>
                        Download Template
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity accessibilityRole="button"
                      style={styles.csvActionBtn}
                      onPress={handleUploadCsv}
                      disabled={csvBusy || (isSuperAdmin && !selectedOrgId)}
                      data-testid="csv-upload"
                    >
                      <Ionicons
                        name="cloud-upload-outline"
                        size={18}
                        color={THEME.colors.primary}
                      />
                      <Text style={styles.csvActionBtnText}>Upload CSV</Text>
                    </TouchableOpacity>
                  </View>
                  {isSuperAdmin && !selectedOrgId && (
                    <Text style={styles.orgRequiredHint}>
                      Pick an organization above to enable the CSV template and
                      upload.
                    </Text>
                  )}

                  {csvBusy && (
                    <ActivityIndicator
                      color={THEME.colors.primary}
                      style={{ marginTop: 12 }}
                    />
                  )}

                  {csvRows.length > 0 && !csvBusy && (
                    <>
                      <View style={styles.csvSummaryRow}>
                        <Ionicons
                          name="document-text-outline"
                          size={14}
                          color={THEME.colors.textMuted}
                        />
                        <Text style={styles.csvSummaryText} numberOfLines={1}>
                          {csvFileName}
                        </Text>
                      </View>
                      <Text
                        style={styles.csvSummaryCount}
                        data-testid="csv-valid-count"
                      >
                        {csvRows.filter((r) => r.valid).length} of{" "}
                        {csvRows.length} rows valid — will create{" "}
                        {csvRows.filter((r) => r.valid).length} user
                        {csvRows.filter((r) => r.valid).length !== 1 ? "s" : ""}
                      </Text>

                      {/* Preview table */}
                      <View style={styles.csvTableHeader}>
                        <Text
                          style={[styles.csvTableHeaderText, { flex: 0.5 }]}
                        >
                          #
                        </Text>
                        <Text
                          style={[styles.csvTableHeaderText, { flex: 1.4 }]}
                        >
                          Name
                        </Text>
                        <Text
                          style={[styles.csvTableHeaderText, { flex: 1.6 }]}
                        >
                          Email
                        </Text>
                        <Text style={[styles.csvTableHeaderText, { flex: 1 }]}>
                          Role
                        </Text>
                        {isOrgAdmin && departments.length > 0 && (
                          <Text style={[styles.csvTableHeaderText, { flex: 1 }]}>
                            Dept
                          </Text>
                        )}
                      </View>
                      {csvRows.map((row, idx) => (
                        <View
                          key={idx}
                          style={[
                            styles.csvTableRow,
                            !row.valid && styles.csvTableRowError,
                          ]}
                          data-testid={`csv-row-${idx}`}
                        >
                          <View style={styles.csvTableRowMain}>
                            <Text style={[styles.csvTableCell, { flex: 0.5 }]}>
                              {idx + 1}
                            </Text>
                            <Text
                              style={[styles.csvTableCell, { flex: 1.4 }]}
                              numberOfLines={1}
                            >
                              {row.name || "—"}
                            </Text>
                            <Text
                              style={[styles.csvTableCell, { flex: 1.6 }]}
                              numberOfLines={1}
                            >
                              {row.email || "—"}
                            </Text>
                            <View
                              style={{
                                flex: 1,
                                flexDirection: "row",
                                alignItems: "center",
                              }}
                            >
                              <Ionicons
                                name={
                                  row.valid
                                    ? "checkmark-circle"
                                    : "close-circle"
                                }
                                size={14}
                                color={row.valid ? THEME.colors.success : THEME.colors.danger}
                              />
                              <Text
                                style={styles.csvTableCell}
                                numberOfLines={1}
                              >
                                {" "}
                                {row.rawRole || "—"}
                              </Text>
                            </View>
                            {isOrgAdmin && departments.length > 0 && (
                              <Text
                                style={[styles.csvTableCell, { flex: 1 }]}
                                numberOfLines={1}
                              >
                                {row.rawDepartment || "—"}
                              </Text>
                            )}
                          </View>
                          {!row.valid && (
                            <Text style={styles.csvRowErrorText}>
                              {row.error}
                            </Text>
                          )}
                        </View>
                      ))}

                      <TouchableOpacity accessibilityRole="button"
                        style={[
                          styles.createBtn,
                          (bulkCreating ||
                            csvRows.filter((r) => r.valid).length === 0) &&
                            styles.btnDisabled,
                        ]}
                        onPress={handleCsvCreate}
                        disabled={
                          bulkCreating ||
                          csvRows.filter((r) => r.valid).length === 0
                        }
                        data-testid="submit-csv-create"
                      >
                        {bulkCreating ? (
                          <ActivityIndicator color={THEME.colors.textInverse} />
                        ) : (
                          <Text style={styles.createBtnText}>
                            Create {csvRows.filter((r) => r.valid).length} User
                            {csvRows.filter((r) => r.valid).length !== 1
                              ? "s"
                              : ""}
                          </Text>
                        )}
                      </TouchableOpacity>
                    </>
                  )}
                </>
              )}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Organization Picker (super_admin only) */}
      <Modal visible={showOrgPicker} animationType="fade" transparent>
<ToastHost />
        <TouchableOpacity accessible={false}
          style={styles.pickerOverlay}
          activeOpacity={1}
          onPress={() => { setShowOrgPicker(false); setShowCreateModal(true); }}
          data-testid="org-picker-overlay"
        >
          <View style={styles.pickerSheet}>
            <ScrollView style={{ maxHeight: 400 }}>
              {orgs.length === 0 ? (
                <Text style={styles.orgPickerEmpty}>
                  No organizations found
                </Text>
              ) : (
                orgs.map((org) => (
                  <TouchableOpacity accessibilityRole="button"
                    key={org.id}
                    style={styles.pickerItem}
                    onPress={() => {
                      setSelectedOrgId(org.id);
                      setShowOrgPicker(false);
                      setShowCreateModal(true);
                      setNewUser((u) => ({ ...u, role: "" }));
                      setBulkRows([{ id: "1", name: "", email: "", role: "" }]);
                    }}
                    data-testid={`org-picker-option-${org.id}`}
                  >
                    <Ionicons
                      name={
                        org.org_type === "clinic"
                          ? "medkit-outline"
                          : "school-outline"
                      }
                      size={18}
                      color={THEME.colors.textSecondary}
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.pickerItemText}>{org.name}</Text>
                      <Text style={styles.orgPickerType}>
                        {org.org_type === "clinic" ? "Clinic" : term("College")}
                      </Text>
                    </View>
                  </TouchableOpacity>
                ))
              )}
            </ScrollView>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Department Picker (org admin only) */}
      <Modal visible={showDeptPicker} animationType="fade" transparent>
<ToastHost />
        <TouchableOpacity accessible={false}
          style={styles.pickerOverlay}
          activeOpacity={1}
          onPress={() => { setShowDeptPicker(false); setShowCreateModal(true); }}
          data-testid="dept-picker-overlay"
        >
          <View style={styles.pickerSheet}>
            <ScrollView style={{ maxHeight: 400 }}>
              <TouchableOpacity accessibilityRole="button"
                style={styles.pickerItem}
                onPress={() => {
                  setSelectedDepartmentId(null);
                  setShowDeptPicker(false);
                  setShowCreateModal(true);
                }}
                data-testid="dept-picker-option-none"
              >
                <Ionicons name="globe-outline" size={18} color={THEME.colors.textSecondary} />
                <Text style={styles.pickerItemText}>{term("Org-wide (no department)")}</Text>
              </TouchableOpacity>
              {departments.map((d) => (
                <TouchableOpacity accessibilityRole="button"
                  key={d.id}
                  style={styles.pickerItem}
                  onPress={() => {
                    setSelectedDepartmentId(d.id);
                    setShowDeptPicker(false);
                    setShowCreateModal(true);
                  }}
                  data-testid={`dept-picker-option-${d.id}`}
                >
                  <Ionicons name="business-outline" size={18} color={THEME.colors.textSecondary} />
                  <Text style={styles.pickerItemText}>{d.name}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Department Picker for Edit User modal (org admin only) */}
      <Modal visible={showEditDeptPicker} animationType="fade" transparent>
<ToastHost />
        <TouchableOpacity accessible={false}
          style={styles.pickerOverlay}
          activeOpacity={1}
          onPress={() => { setShowEditDeptPicker(false); setShowEditModal(true); }}
          data-testid="edit-dept-picker-overlay"
        >
          <View style={styles.pickerSheet}>
            <ScrollView style={{ maxHeight: 400 }}>
              <TouchableOpacity accessibilityRole="button"
                style={styles.pickerItem}
                onPress={() => {
                  setEditForm({ ...editForm, departmentId: null });
                  setShowEditDeptPicker(false);
                  setShowEditModal(true);
                }}
                data-testid="edit-dept-picker-option-none"
              >
                <Ionicons name="globe-outline" size={18} color={THEME.colors.textSecondary} />
                <Text style={styles.pickerItemText}>{term("Org-wide (no department)")}</Text>
              </TouchableOpacity>
              {departments.map((d) => (
                <TouchableOpacity accessibilityRole="button"
                  key={d.id}
                  style={styles.pickerItem}
                  onPress={() => {
                    setEditForm({ ...editForm, departmentId: d.id });
                    setShowEditDeptPicker(false);
                    setShowEditModal(true);
                  }}
                  data-testid={`edit-dept-picker-option-${d.id}`}
                >
                  <Ionicons name="business-outline" size={18} color={THEME.colors.textSecondary} />
                  <Text style={styles.pickerItemText}>{d.name}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Bulk Role Picker */}
      <Modal visible={!!bulkRolePickerRowId} animationType="fade" transparent>
<ToastHost />
        <TouchableOpacity accessible={false}
          style={styles.pickerOverlay}
          activeOpacity={1}
          onPress={() => setBulkRolePickerRowId(null)}
          data-testid="bulk-role-picker-overlay"
        >
          <View style={styles.pickerSheet}>
            {roleOptions.map((option) => (
              <TouchableOpacity accessibilityRole="button"
                key={option.value}
                style={styles.pickerItem}
                onPress={() => {
                  if (bulkRolePickerRowId)
                    updateBulkRow(bulkRolePickerRowId, { role: option.value });
                  setBulkRolePickerRowId(null);
                }}
                data-testid={`bulk-role-picker-option-${option.value}`}
              >
                <View
                  style={[
                    styles.roleDot,
                    { backgroundColor: ROLE_COLORS[option.value] || THEME.colors.textMuted },
                  ]}
                />
                <Text style={styles.pickerItemText}>{option.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Bulk Create Results */}
      <Modal visible={!!bulkResults} animationType="slide" transparent>
<ToastHost />
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent} data-testid="bulk-results-modal">
            <ScrollView showsVerticalScrollIndicator={false}>
              <View style={styles.modalHeader}>
                <Text accessibilityRole="header" style={styles.modalTitle}>
                  {(bulkResults || []).filter((r) => r.success).length}/
                  {(bulkResults || []).length} Users Created
                </Text>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close"
                  onPress={() => setBulkResults(null)}
                  data-testid="close-bulk-results-btn"
                >
                  <Ionicons name="close" size={24} color={THEME.colors.textSecondary} />
                </TouchableOpacity>
              </View>

              {(bulkResults || []).map((r, idx) => (
                <View
                  key={idx}
                  style={[
                    styles.resultCard,
                    !r.success && styles.resultCardError,
                  ]}
                >
                  <View style={styles.resultRow}>
                    <Ionicons
                      name={r.success ? "checkmark-circle" : "close-circle"}
                      size={18}
                      color={r.success ? THEME.colors.success : THEME.colors.danger}
                    />
                    <Text style={styles.resultName}>{r.name}</Text>
                  </View>
                  <Text style={styles.resultEmail}>{r.email}</Text>
                  {r.success ? (
                    <>
                      <View style={styles.resultPwRow}>
                        <Text style={styles.resultPw}>{r.password}</Text>
                        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Copy"
                          onPress={() =>
                            copyToClipboard(`${r.email} / ${r.password}`)
                          }
                          data-testid={`copy-credentials-${idx}`}
                        >
                          <Ionicons
                            name="copy-outline"
                            size={18}
                            color={THEME.colors.primary}
                          />
                        </TouchableOpacity>
                      </View>
                      <View style={styles.resultEmailedRow}>
                        <Ionicons
                          name={r.emailSent ? "mail" : "mail-outline"}
                          size={13}
                          color={r.emailSent ? THEME.colors.success : THEME.colors.iconMuted}
                        />
                        <Text style={styles.resultEmailedText}>
                          {r.emailSent
                            ? "Credentials emailed to user"
                            : "Email not sent — share manually"}
                        </Text>
                      </View>
                    </>
                  ) : (
                    <Text style={styles.resultError}>{r.error}</Text>
                  )}
                </View>
              ))}

              <TouchableOpacity accessibilityRole="button"
                style={styles.createBtn}
                onPress={() => setBulkResults(null)}
                data-testid="done-bulk-results"
              >
                <Text style={styles.createBtnText}>Done</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Edit User Modal */}
      <Modal visible={showEditModal} animationType="slide" transparent>
<ToastHost />
        {/* Keyboard-aware sheet: on Android edge-to-edge (SDK 54) the window
            no longer resizes, so the keyboard would cover the lower inputs. */}
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View style={styles.modalContent} data-testid="edit-user-modal">
            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              <View style={styles.modalHeader}>
                <Text accessibilityRole="header" style={styles.modalTitle}>Edit User</Text>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close"
                  onPress={() => {
                    setShowEditModal(false);
                    setEditingUser(null);
                  }}
                  data-testid="close-edit-modal-btn"
                >
                  <Ionicons name="close" size={24} color={THEME.colors.textSecondary} />
                </TouchableOpacity>
              </View>

              {editingUser && (
                <View style={styles.editUserInfo}>
                  <View
                    style={[
                      styles.editAvatar,
                      {
                        backgroundColor:
                          ROLE_COLORS[editingUser.role] || THEME.colors.textMuted,
                      },
                    ]}
                  >
                    <Text style={styles.editAvatarText}>
                      {editingUser.name
                        ?.split(" ")
                        .map((n: string) => n[0])
                        .join("")
                        .toUpperCase()
                        .slice(0, 2)}
                    </Text>
                  </View>
                  <Text style={styles.editEmail}>{editingUser.email}</Text>
                </View>
              )}

              <Text style={styles.inputLabel}>Full Name</Text>
              <TextInput accessibilityLabel="Full Name"
                style={styles.input}
                placeholder="Full Name"
                placeholderTextColor={THEME.colors.placeholder}
                value={editForm.name}
                onChangeText={(text) =>
                  setEditForm({ ...editForm, name: text })
                }
                data-testid="edit-input-name"
              />

              <Text style={styles.inputLabel}>Email</Text>
              <TextInput accessibilityLabel="Email"
                style={styles.input}
                placeholder="Email"
                placeholderTextColor={THEME.colors.placeholder}
                value={editForm.email}
                onChangeText={(text) =>
                  setEditForm({ ...editForm, email: text })
                }
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="off"
                textContentType="emailAddress"
                data-testid="edit-input-email"
                testID="edit-input-email"
              />

              <Text style={styles.inputLabel}>Change Role</Text>
              {renderRoleSelector(editForm.role, (role) =>
                setEditForm({ ...editForm, role }),
              )}

              {isOrgAdmin && departments.length > 0 && (
                <>
                  <Text style={styles.inputLabel}>{term("Department")}</Text>
                  <TouchableOpacity accessibilityRole="button"
                    style={styles.orgPickerBtn}
                    onPress={() => { setShowEditModal(false); setShowEditDeptPicker(true); }}
                    data-testid="edit-dept-picker-btn"
                  >
                    <Text
                      style={
                        editForm.departmentId
                          ? styles.orgPickerName
                          : styles.orgPickerPlaceholder
                      }
                    >
                      {editForm.departmentId
                        ? departmentName(editForm.departmentId)
                        : term("Org-wide (no department)")}
                    </Text>
                    <Ionicons name="chevron-down" size={18} color={THEME.colors.textSecondary} />
                  </TouchableOpacity>
                </>
              )}

              <Text style={styles.inputLabel}>
                Reset Password (leave empty to keep current)
              </Text>
              <TextInput accessibilityLabel="Reset Password (leave empty to keep current)"
                style={styles.input}
                placeholder="New password (optional)"
                placeholderTextColor={THEME.colors.placeholder}
                value={editForm.password}
                onChangeText={(text) =>
                  setEditForm({ ...editForm, password: text })
                }
                secureTextEntry
                data-testid="edit-input-password"
              />

              <TouchableOpacity accessibilityRole="button"
                style={[styles.updateBtn, updating && styles.btnDisabled]}
                onPress={handleUpdateUser}
                disabled={updating}
                data-testid="submit-edit-user"
              >
                {updating ? (
                  <ActivityIndicator color={THEME.colors.textInverse} />
                ) : (
                  <Text style={styles.createBtnText}>Save Changes</Text>
                )}
              </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: THEME.colors.surfaceSubtle,
  },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.border,
    backgroundColor: THEME.colors.surface,
  },
  headerTitle: {
    flex: 1,
    fontSize: 20,
    fontWeight: '700',
    color: THEME.colors.text,
    marginLeft: 8,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  accessDenied: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 32,
    gap: 12,
  },
  accessDeniedText: {
    fontSize: 20,
    fontWeight: "700",
    color: THEME.colors.text,
  },
  accessDeniedSubtext: {
    fontSize: 14,
    color: THEME.colors.textMuted,
    textAlign: "center",
  },
  // Org Header Banner
  orgHeaderCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: THEME.colors.surface,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.borderLight,
  },
  orgLogo: {
    width: 50,
    height: 50,
    borderRadius: 12,
  },
  orgLogoPlaceholder: {
    backgroundColor: THEME.colors.primaryLight,
    justifyContent: "center",
    alignItems: "center",
  },
  orgName: {
    fontSize: 18,
    fontWeight: "800",
    color: THEME.colors.text,
    flex: 1,
    flexWrap: "wrap",
  },
  orgMeta: {
    fontSize: 12,
    color: THEME.colors.textMuted,
    marginTop: 2,
    fontWeight: "600",
  },
  orgMetaDept: {
    fontSize: 12,
    color: THEME.colors.primary,
    marginTop: 2,
    fontWeight: "600",
  },
  headerSettingsBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: THEME.colors.primaryLight,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 8,
  },
  headerAddBtnSolid: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: THEME.colors.primary,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
    shadowColor: THEME.colors.primary,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
    elevation: 3,
  },
  headerAddBtnSolidText: {
    fontSize: 13,
    color: THEME.colors.textInverse,
    fontWeight: "800",
    marginLeft: 6,
  },

  // Onboarding Tab Cards
  tabCardsContainer: {
    flexDirection: "row",
    backgroundColor: THEME.colors.surface,
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 12,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.borderLight,
  },
  tabCard: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    padding: 12,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: THEME.colors.border,
    backgroundColor: THEME.colors.surface,
  },
  tabCardActiveBlue: {
    borderColor: THEME.colors.primary,
    shadowColor: THEME.colors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 3,
  },
  tabCardActiveOrange: {
    borderColor: THEME.colors.warningBorder,
    shadowColor: THEME.colors.warning,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 3,
  },
  tabIconBg: {
    width: 42,
    height: 42,
    borderRadius: 21,
    justifyContent: "center",
    alignItems: "center",
  },
  tabIconBgActiveBlue: {
    backgroundColor: THEME.colors.primaryLight,
  },
  tabIconBgActiveOrange: {
    backgroundColor: THEME.colors.warningLight,
  },
  tabIconBgInactive: {
    backgroundColor: THEME.colors.background,
  },
  tabCardLabel: {
    fontSize: 12,
    fontWeight: "700",
  },
  tabCardCount: {
    fontSize: 22,
    fontWeight: "800",
    color: THEME.colors.text,
    marginTop: 2,
  },
  tabCardSubtitleTrend: {
    fontSize: 12,
    fontWeight: "800",
    color: THEME.colors.success,
    marginTop: 2,
  },
  tabCardSubtitleAction: {
    fontSize: 12,
    fontWeight: "800",
    color: THEME.colors.warning,
    marginTop: 2,
  },

  // Filters Scroll
  stickyControlsContainer: {
    backgroundColor: THEME.colors.surface,
  },
  filterContainer: {
    backgroundColor: THEME.colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.borderLight,
    paddingVertical: 10,
  },
  filterScroll: {
    paddingHorizontal: 16,
    gap: 8,
  },
  filterChip: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: THEME.colors.background,
  },
  filterChipActive: {
    backgroundColor: THEME.colors.primary,
  },
  filterChipText: {
    fontSize: 13,
    fontWeight: "700",
    color: THEME.colors.textMuted,
  },
  filterChipTextActive: {
    color: THEME.colors.textInverse,
  },

  // Search & Sort Row
  searchSortRow: {
    flexDirection: "row",
    backgroundColor: THEME.colors.surface,
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 12,
    alignItems: "center",
  },
  searchContainer: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: THEME.colors.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 44,
    backgroundColor: THEME.colors.surfaceSubtle,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: THEME.colors.text,
    fontWeight: "600",
    padding: 0,
  },
  sortBtn: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: THEME.colors.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 44,
    backgroundColor: THEME.colors.surface,
  },
  sortText: {
    fontSize: 12,
    fontWeight: "700",
    color: THEME.colors.textBody,
  },
  summaryLabelRow: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 2,
    backgroundColor: THEME.colors.surfaceSubtle,
  },
  summaryCountText: {
    fontSize: 13,
    color: THEME.colors.textMuted,
    fontWeight: "700",
  },

  // List & Cards
  listContent: {
    paddingBottom: 90,
  },
  userCard: {
    backgroundColor: THEME.colors.surface,
    borderRadius: 20,
    padding: 12,
    marginBottom: 12,
    marginHorizontal: 16,
    shadowColor: THEME.colors.surfaceDark,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.04,
    shadowRadius: 12,
    elevation: 3,
    borderWidth: 1,
    borderColor: THEME.colors.border,
  },
  userRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  avatarCardBg: {
    width: 90,
    height: 90,
    borderRadius: 14,
    justifyContent: "center",
    alignItems: "center",
    position: "relative",
  },
  avatarRing: {
    width: 66,
    height: 66,
    borderRadius: 33,
    borderWidth: 2,
    padding: 2,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: THEME.colors.surface,
  },
  avatarStatusDot: {
    position: "absolute",
    bottom: 4,
    right: 4,
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: THEME.colors.surface,
    zIndex: 2,
  },
  userAvatarImage: {
    width: 58,
    height: 58,
    borderRadius: 29,
  },
  userAvatarFallback: {
    width: 60,
    height: 60,
    borderRadius: 30,
    justifyContent: "center",
    alignItems: "center",
  },
  avatarText: {
    color: THEME.colors.textInverse,
    fontSize: 20,
    fontWeight: "800",
  },
  userInfo: {
    flex: 1,
    marginLeft: 14,
  },
  userName: {
    fontSize: 18,
    fontWeight: "800",
    color: THEME.colors.text,
  },
  roleBadge: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    gap: 4,
  },
  roleText: {
    fontSize: 12,
    fontWeight: "700",
  },
  deptBadge: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: THEME.colors.surfaceMuted,
    borderWidth: 1,
    borderColor: THEME.colors.borderStrong,
    borderRadius: 20,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginTop: 0,
    gap: 4,
    flexShrink: 1,
  },
  deptBadgeText: {
    fontSize: 11,
    fontWeight: "700",
    color: THEME.colors.textSecondary,
  },
  adminBadge: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: THEME.colors.goldLight,
    borderWidth: 1,
    borderColor: THEME.colors.goldBorder,
    borderRadius: 20,
    paddingHorizontal: 8,
    paddingVertical: 3,
    gap: 4,
  },
  adminBadgeText: {
    fontSize: 11,
    fontWeight: "700",
    color: THEME.colors.gold,
  },
  deptInheritHint: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: THEME.colors.surfaceMuted,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginTop: 4,
    marginBottom: 8,
    gap: 6,
  },
  deptInheritHintText: {
    fontSize: 12,
    color: THEME.colors.textSecondary,
    fontWeight: "600",
  },
  emailRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 6,
  },
  userEmail: {
    fontSize: 12,
    color: THEME.colors.textMuted,
    fontWeight: "500",
    flex: 1,
  },
  onboardStatusRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 8,
  },
  statusTag: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  statusTagText: {
    fontSize: 11,
    fontWeight: "700",
  },
  statusBullet: {
    color: THEME.colors.textMuted,
    marginHorizontal: 8,
    fontSize: 12,
  },
  statusTimeText: {
    fontSize: 12,
    color: THEME.colors.textMuted,
    fontWeight: "600",
    flex: 1,
  },
  actionColumn: {
    justifyContent: "center",
    alignItems: "center",
    marginLeft: 8,
  },
  circleActionBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: THEME.colors.surface,
  },
  emptyState: {
    alignItems: "center",
    padding: 48,
    gap: 12,
  },
  emptyText: {
    fontSize: 16,
    color: THEME.colors.textMuted,
  },
  fab: {
    position: "absolute",
    right: 20,
    bottom: 20,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: THEME.colors.primary,
    justifyContent: "center",
    alignItems: "center",
    shadowColor: THEME.colors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 6,
    elevation: 8,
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
    padding: 24,
    paddingBottom: 40,
    maxHeight: "85%",
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 16,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: "700",
    color: THEME.colors.text,
  },
  editUserInfo: {
    alignItems: "center",
    marginBottom: 16,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.borderLight,
  },
  editAvatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 8,
  },
  editAvatarText: {
    color: THEME.colors.textInverse,
    fontSize: 20,
    fontWeight: "700",
  },
  editEmail: {
    fontSize: 14,
    color: THEME.colors.textMuted,
  },
  inputLabel: {
    fontSize: 13,
    fontWeight: "600",
    color: THEME.colors.textBody,
    marginBottom: 6,
    marginTop: 12,
  },
  input: {
    borderWidth: 1,
    borderColor: THEME.colors.borderStrong,
    borderRadius: 10,
    padding: 12,
    fontSize: 15,
    color: THEME.colors.text,
    backgroundColor: THEME.colors.surfaceSubtle,
  },
  roleSelector: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 4,
  },
  roleOption: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: THEME.colors.borderStrong,
    backgroundColor: THEME.colors.surface,
  },
  roleOptionText: {
    fontSize: 13,
    fontWeight: "600",
    color: THEME.colors.textSecondary,
  },
  roleOptionTextActive: {
    color: THEME.colors.textInverse,
  },
  createBtn: {
    backgroundColor: THEME.colors.primary,
    borderRadius: 12,
    padding: 16,
    alignItems: "center",
    marginTop: 24,
  },
  modeToggle: {
    flexDirection: "row",
    backgroundColor: THEME.colors.surfaceMuted,
    borderRadius: 10,
    padding: 4,
    marginTop: 16,
    marginBottom: 8,
  },
  modeToggleBtn: {
    flex: 1,
    paddingVertical: 9,
    alignItems: "center",
    borderRadius: 8,
  },
  modeToggleBtnActive: {
    backgroundColor: THEME.colors.surface,
    shadowColor: THEME.colors.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  modeToggleText: {
    fontSize: 13,
    fontWeight: "600",
    color: THEME.colors.textMuted,
  },
  modeToggleTextActive: {
    color: THEME.colors.primary,
  },
  bulkHint: {
    fontSize: 12,
    color: THEME.colors.textMuted,
    marginTop: 8,
    marginBottom: 12,
    lineHeight: 17,
  },
  bulkRow: {
    backgroundColor: THEME.colors.surfaceSubtle,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: THEME.colors.border,
    padding: 12,
    marginBottom: 10,
  },
  bulkRowHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
  },
  bulkRowNumber: {
    fontSize: 12,
    fontWeight: "700",
    color: THEME.colors.textMuted,
  },
  bulkRolePicker: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderColor: THEME.colors.borderStrong,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 8,
    backgroundColor: THEME.colors.surface,
  },
  bulkRolePickerText: {
    flex: 1,
    fontSize: 14,
    color: THEME.colors.text,
  },
  roleDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  addRowBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderWidth: 1.5,
    borderColor: THEME.colors.primary,
    borderStyle: "dashed",
    borderRadius: 10,
    paddingVertical: 12,
    marginTop: 4,
  },
  addRowBtnText: {
    color: THEME.colors.primary,
    fontSize: 14,
    fontWeight: "600",
  },
  pickerOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.4)",
    justifyContent: "center",
    alignItems: "center",
    padding: 30,
  },
  pickerSheet: {
    backgroundColor: THEME.colors.surface,
    borderRadius: 14,
    padding: 8,
    width: "100%",
    maxWidth: 320,
  },
  pickerItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 8,
  },
  pickerItemText: {
    fontSize: 15,
    color: THEME.colors.text,
  },
  resultCard: {
    backgroundColor: THEME.colors.background,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: THEME.colors.successBorder,
    padding: 12,
    marginBottom: 8,
  },
  resultCardError: {
    backgroundColor: THEME.colors.dangerLight,
    borderColor: THEME.colors.dangerBorder,
  },
  resultRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  resultName: {
    fontSize: 14,
    fontWeight: "700",
    color: THEME.colors.text,
  },
  resultEmail: {
    fontSize: 12,
    color: THEME.colors.textSecondary,
    marginTop: 2,
    marginLeft: 26,
  },
  resultPwRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: THEME.colors.surface,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginTop: 8,
    marginLeft: 26,
  },
  resultPw: {
    fontSize: 14,
    fontFamily: "monospace",
    color: THEME.colors.text,
    letterSpacing: 0.5,
  },
  resultEmailedRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginTop: 6,
    marginLeft: 26,
  },
  resultEmailedText: {
    fontSize: 12,
    color: THEME.colors.textMuted,
  },
  resultError: {
    fontSize: 12,
    color: THEME.colors.danger,
    marginTop: 4,
    marginLeft: 26,
  },
  csvInstructions: {
    backgroundColor: THEME.colors.primarySubtle,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: THEME.colors.primaryBorder,
    padding: 12,
    marginTop: 12,
  },
  csvInstructionsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 6,
  },
  csvInstructionsTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: THEME.colors.primary,
  },
  csvInstructionsText: {
    fontSize: 12,
    lineHeight: 18,
    color: THEME.colors.textBody,
  },
  csvMono: {
    fontFamily: "monospace",
    fontWeight: "700",
  },
  csvActionsRow: {
    flexDirection: "row",
    gap: 10,
    marginTop: 14,
  },
  csvActionBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderWidth: 1.5,
    borderColor: THEME.colors.primary,
    borderRadius: 10,
    paddingVertical: 12,
  },
  csvActionBtnText: {
    color: THEME.colors.primary,
    fontSize: 13,
    fontWeight: "600",
  },
  csvSummaryRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 18,
  },
  csvSummaryText: {
    fontSize: 12,
    color: THEME.colors.textMuted,
    flexShrink: 1,
  },
  csvSummaryCount: {
    fontSize: 13,
    fontWeight: "700",
    color: THEME.colors.text,
    marginTop: 4,
    marginBottom: 10,
  },
  csvTableHeader: {
    flexDirection: "row",
    backgroundColor: THEME.colors.surfaceMuted,
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  csvTableHeaderText: {
    fontSize: 12,
    fontWeight: "700",
    color: THEME.colors.textSecondary,
    textTransform: "uppercase",
  },
  csvTableRow: {
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.borderLight,
    paddingHorizontal: 10,
    paddingVertical: 9,
    backgroundColor: THEME.colors.surface,
  },
  csvTableRowError: {
    backgroundColor: THEME.colors.dangerLight,
  },
  csvTableRowMain: {
    flexDirection: "row",
    alignItems: "center",
  },
  csvTableCell: {
    fontSize: 12,
    color: THEME.colors.text,
  },
  csvRowErrorText: {
    fontSize: 12,
    color: THEME.colors.danger,
    marginTop: 3,
  },
  orgPickerBtn: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1.5,
    borderColor: THEME.colors.borderStrong,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: THEME.colors.surfaceSubtle,
  },
  orgPickerName: {
    fontSize: 14,
    fontWeight: "600",
    color: THEME.colors.text,
  },
  orgPickerType: {
    fontSize: 12,
    color: THEME.colors.textMuted,
    marginTop: 2,
  },
  orgPickerPlaceholder: {
    flex: 1,
    fontSize: 14,
    color: THEME.colors.textMuted,
  },
  orgPickerEmpty: {
    fontSize: 13,
    color: THEME.colors.textMuted,
    textAlign: "center",
    padding: 20,
  },
  orgRequiredHint: {
    fontSize: 12,
    color: THEME.colors.warning,
    marginTop: 8,
  },
  updateBtn: {
    backgroundColor: THEME.colors.success,
    borderRadius: 12,
    padding: 16,
    alignItems: "center",
    marginTop: 24,
  },
  btnDisabled: {
    opacity: 0.6,
  },
  createBtnText: {
    color: THEME.colors.textInverse,
    fontSize: 16,
    fontWeight: "700",
  },
  sortModalContent: {
    backgroundColor: THEME.colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 24,
    paddingBottom: 40,
    shadowColor: THEME.colors.black,
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.1,
    shadowRadius: 10,
    elevation: 10,
  },
  sortModalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 16,
  },
  sortModalTitle: {
    fontSize: 18,
    fontWeight: "800",
    color: THEME.colors.text,
  },
  sortOptionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: THEME.colors.borderLight,
    backgroundColor: THEME.colors.surfaceSubtle,
  },
  sortOptionRowActive: {
    borderColor: THEME.colors.primary,
    backgroundColor: THEME.colors.primaryLight,
  },
  sortOptionLabel: {
    fontSize: 14,
    fontWeight: "700",
    color: THEME.colors.textBody,
  },
  sortOptionLabelActive: {
    color: THEME.colors.primary,
  },
  popoverOverlayInvisible: {
    flex: 1,
    backgroundColor: "transparent",
  },
  popoverCardAnchor: {
    position: "absolute",
    right: 16,
    width: 220,
    backgroundColor: THEME.colors.surface,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: THEME.colors.primary,
    paddingVertical: 4,
    shadowColor: THEME.colors.black,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 5,
    overflow: "hidden",
  },
  popoverRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 14,
    paddingHorizontal: 20,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.borderLight,
  },
  popoverRowText: {
    fontSize: 15,
    fontWeight: "700",
    color: THEME.colors.primary,
  },
});
