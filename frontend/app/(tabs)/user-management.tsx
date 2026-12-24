import React, { useRef, useState, useEffect, useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Alert,
  TextInput,
  Modal,
  Image,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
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
import { useScrollTopOnTabPress } from "@/hooks/useScrollTopOnTabPress";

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
  // Tap the bottom-tab icon → scroll this screen back to the top.
  const tabScrollRef = useRef<any>(null);
  useScrollTopOnTabPress(tabScrollRef);
  const { user } = useAuth();
  const router = useRouter();
  const [users, setUsers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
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
  // Nurses can cover several departments/units — multi-select list for them.
  const [createDeptIds, setCreateDeptIds] = useState<string[]>([]);
  const toggleId = (list: string[], id: string) =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
  const deptNames = (ids: string[]) =>
    ids.map((id) => departmentName(id)).filter(Boolean).join(", ");
  const userDeptIds = (u: any): string[] => {
    const out: string[] = [];
    [u?.department_id, ...(u?.department_ids || [])].forEach((d: any) => {
      if (d && !out.includes(d)) out.push(d);
    });
    return out;
  };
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
    setCreateDeptIds([]);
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
        Alert.alert("Template ready", `Saved to ${uri}`);
      }
    } catch (e: any) {
      Alert.alert("Error", e?.message || "Could not create the template file");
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
        Alert.alert("Empty CSV", "That file has no rows.");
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
      Alert.alert("Error", e?.message || "Could not read that CSV file");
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
      Alert.alert(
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
      Alert.alert("Error", "Every row needs a name and a valid email");
      return;
    }
    if (isSuperAdmin && !selectedOrgId) {
      Alert.alert("Error", "Pick an organization first");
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
    departmentIds: [] as string[],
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
    } catch (error: any) {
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
              Alert.alert(
                "Success",
                resp.data?.email_sent
                  ? "New credentials have been emailed."
                  : "Password reset, but the email could not be sent — share it manually.",
              );
            } catch (error: any) {
              Alert.alert(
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
      Alert.alert("Error", "Please fill in all fields");
      return;
    }
    if (isSuperAdmin && !selectedOrgId) {
      Alert.alert("Error", "Pick an organization first");
      return;
    }
    setCreating(true);
    try {
      const payload: any = { ...newUser };
      if (isSuperAdmin) payload.org_id = selectedOrgId;
      if (isOrgAdmin && newUser.role === "nurse") {
        if (createDeptIds.length) payload.department_ids = createDeptIds;
      } else if (isOrgAdmin && selectedDepartmentId) {
        payload.department_id = selectedDepartmentId;
      }
      const resp = await api.post("/users", payload);
      Alert.alert(
        "Success",
        resp.data?.email_sent
          ? "User created. Login credentials have been emailed to them."
          : "User created, but the credentials email could not be sent — share the password manually.",
      );
      setShowCreateModal(false);
      setNewUser({ name: "", email: "", password: "", role: defaultRole });
      loadUsers();
    } catch (error: any) {
      Alert.alert(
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
      departmentIds: userDeptIds(u),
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
        Alert.alert("Invalid Email", "Please enter a valid email address.");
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
    if (isOrgAdmin && editForm.role === "nurse") {
      const before = userDeptIds(editingUser);
      const after = editForm.departmentIds;
      if (before.length !== after.length || before.some((d, i) => d !== after[i])) {
        payload.department_ids = after;
      }
    } else if (
      isOrgAdmin &&
      (editForm.departmentId || null) !== (editingUser.department_id || null)
    ) {
      payload.department_id = editForm.departmentId || "";
    }
    if (Object.keys(payload).length === 0) {
      Alert.alert("No Changes", "No fields were modified");
      return;
    }
    setUpdating(true);
    try {
      await api.put(`/users/${editingUser.id}`, payload);
      Alert.alert("Success", "User updated successfully");
      setShowEditModal(false);
      setEditingUser(null);
      loadUsers();
    } catch (error: any) {
      Alert.alert(
        "Error",
        error.response?.data?.detail || "Failed to update user",
      );
    } finally {
      setUpdating(false);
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
            Alert.alert("Success", "User deleted");
            loadUsers();
          } catch (error: any) {
            Alert.alert(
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
          <Text style={styles.headerTitle}>User Management</Text>
        </View>
        <View style={styles.accessDenied}>
          <Ionicons name="lock-closed" size={48} color="#CCC" />
          <Text style={styles.accessDeniedText}>Access Restricted</Text>
          <Text style={styles.accessDeniedSubtext}>
            Only administrators and implant incharge can manage users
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
          return { bg: "#F3E5F5", border: "#E1BEE7", text: "#5C35A3" };
        case "supervisor":
          return { bg: "#E8F0FE", border: "#D2E3FC", text: "#1A73E8" };
        case "student":
          return { bg: "#E8F0FE", border: "#D2E3FC", text: "#1A73E8" };
        case "implant_incharge":
          return { bg: "#FFF3E0", border: "#FFE0B2", text: "#E65100" };
        case "nurse":
          return { bg: "#FCE4EC", border: "#F8BBD0", text: "#C2185B" };
        default:
          return { bg: "#ECEFF1", border: "#CFD8DC", text: "#546E7A" };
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
      <TouchableOpacity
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
                    backgroundColor: ROLE_COLORS[item.role] || "#757575",
                    borderColor: "#FFF",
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
                { backgroundColor: onboarded ? "#4CAF50" : "#B0BEC5" },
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
              {(item.role === "nurse" ? userDeptIds(item) : [item.department_id])
                .filter((d: any) => !!departmentName(d))
                .map((d: string) => (
                  <View key={d} style={styles.deptBadge} data-testid={`user-dept-${item.id}-${d}`}>
                    <Ionicons name="business-outline" size={11} color="#546E7A" />
                    <Text style={styles.deptBadgeText} numberOfLines={1}>
                      {departmentName(d)}
                    </Text>
                  </View>
                ))}
              {item.is_admin && (
                <View style={styles.adminBadge} data-testid={`user-admin-${item.id}`}>
                  <Ionicons name="star" size={11} color="#B8860B" />
                  <Text style={styles.adminBadgeText}>Org Admin</Text>
                </View>
              )}
            </View>

            {/* Email with envelope icon */}
            <View style={styles.emailRow}>
              <Ionicons
                name="mail-outline"
                size={13}
                color="#64748B"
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
                  { backgroundColor: onboarded ? "#E8F5E9" : "#ECEFF1" },
                ]}
              >
                <Text
                  style={[
                    styles.statusTagText,
                    { color: onboarded ? "#2E7D32" : "#546E7A" },
                  ]}
                >
                  {onboarded ? "Active" : "Inactive"}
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
            <TouchableOpacity
              style={[styles.circleActionBtn, { borderColor: "#E2E8F0" }]}
              onPress={(e) => {
                e.stopPropagation();
                const { pageX, pageY } = e.nativeEvent;
                setOptionsMenuPosition({ x: pageX, y: pageY });
                setSelectedUserForOptions(item);
              }}
              data-testid={`user-options-${item.id}`}
            >
              <Ionicons name="ellipsis-vertical" size={18} color="#546E7A" />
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
      filtered = filtered.filter(
        (u) => u.department_id === filterDepartment || (u.department_ids || []).includes(filterDepartment),
      );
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

  const filters = [
    { key: "all", label: "All" },
    { key: "student", label: "Students" },
    { key: "supervisor", label: "Supervisors" },
    { key: "implant_incharge", label: "Incharge" },
    { key: "nurse", label: "Nurses" },
    { key: "administrator", label: "Admins" },
  ];

  const renderRoleSelector = (
    selectedRole: string,
    onSelect: (role: string) => void,
  ) => (
    <View style={styles.roleSelector}>
      {roleOptions.map((option) => (
        <TouchableOpacity
          key={option.value}
          style={[
            styles.roleOption,
            selectedRole === option.value && {
              backgroundColor: ROLE_COLORS[option.value] || "#007AFF",
              borderColor: ROLE_COLORS[option.value] || "#007AFF",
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
              color="#1565C0"
            />
          </View>
        )}
        <View style={{ flex: 1, marginLeft: 12, marginRight: 8 }}>
          <Text style={styles.orgName}>{myOrg.name}</Text>
          <Text style={styles.orgMeta}>
            {myOrg.org_type === "clinic" ? "Dental Clinic" : "Dental College"}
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
        {isOrgAdmin && (
          <TouchableOpacity
            style={styles.headerSettingsBtn}
            onPress={() => router.push('/admin/departments' as any)}
            data-testid="org-departments-btn"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name="business-outline" size={18} color="#1565C0" />
          </TouchableOpacity>
        )}
        {isIncharge && (
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Settings"
            style={styles.headerSettingsBtn}
            onPress={() => router.push('/admin/scheduling-settings')}
            data-testid="org-settings-btn"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name="settings-outline" size={18} color="#1565C0" />
          </TouchableOpacity>
        )}
      </View>
    );
  };

  const renderTabCards = () => {
    return (
      <View style={styles.tabCardsContainer}>
        <TouchableOpacity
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
                color={onboardingFilter === "all" ? "#1A73E8" : "#78909C"}
              />
            </View>
            <View style={{ marginLeft: 10, flex: 1 }}>
              <Text
                style={[
                  styles.tabCardLabel,
                  { color: onboardingFilter === "all" ? "#1A73E8" : "#78909C" },
                ]}
              >
                All Users
              </Text>
              <Text style={styles.tabCardCount}>{users.length}</Text>
            </View>
          </View>
        </TouchableOpacity>

        <TouchableOpacity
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
                color={onboardingFilter === "pending" ? "#FF6D00" : "#78909C"}
              />
            </View>
            <View style={{ marginLeft: 10, flex: 1 }}>
              <Text
                style={[
                  styles.tabCardLabel,
                  {
                    color:
                      onboardingFilter === "pending" ? "#FF6D00" : "#78909C",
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
                <TouchableOpacity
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
                  <TouchableOpacity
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
              color="#64748B"
              style={{ marginRight: 8 }}
            />
            <TextInput
              style={styles.searchInput}
              placeholder="Search by name, email or role..."
              placeholderTextColor="#94A3B8"
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
          </View>
          <TouchableOpacity
            style={styles.sortBtn}
            onPress={() => setShowSortModal(true)}
          >
            <Ionicons
              name="options-outline"
              size={14}
              color="#546E7A"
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
              color="#546E7A"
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
        <Text style={styles.headerTitle}>User Management</Text>
      </View>
      {loading ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#1A73E8" />
        </View>
      ) : (
        <FlatList ref={tabScrollRef}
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
          ListEmptyComponent={
            displayedUsers.length === 0 ? (
              <View style={styles.emptyState}>
                <Ionicons
                  name={
                    onboardingFilter === "pending"
                      ? "checkmark-done-outline"
                      : "people-outline"
                  }
                  size={48}
                  color="#CCC"
                />
                <Text style={styles.emptyText}>
                  {onboardingFilter === "pending"
                    ? "Everyone has logged in — nothing pending"
                    : "No users found"}
                </Text>
              </View>
            ) : null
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
        <TouchableOpacity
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
            <TouchableOpacity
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
                color="#1A73E8"
                style={{ marginRight: 12 }}
              />
              <Text style={styles.popoverRowText}>Edit</Text>
            </TouchableOpacity>

            {!selectedUserForOptions?.first_login_at && (
              <TouchableOpacity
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
                  color="#1A73E8"
                  style={{ marginRight: 12 }}
                />
                <Text style={styles.popoverRowText}>Resend Credentials</Text>
              </TouchableOpacity>
            )}

            {selectedUserForOptions?.id !== user?.id && (
              <TouchableOpacity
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
                  color="#EF5350"
                  style={{ marginRight: 12 }}
                />
                <Text style={[styles.popoverRowText, { color: "#EF5350" }]}>
                  Delete
                </Text>
              </TouchableOpacity>
            )}
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Create User FAB */}
      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Add person" hitSlop={10}
        style={styles.fab}
        onPress={openCreateModal}
        data-testid="create-user-fab"
      >
        <Ionicons name="person-add" size={24} color="#FFF" />
      </TouchableOpacity>

      {/* Sort Options Bottom Sheet Modal */}
      <Modal
        visible={showSortModal}
        animationType="slide"
        transparent
        onRequestClose={() => setShowSortModal(false)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setShowSortModal(false)}
        >
          <TouchableOpacity style={styles.sortModalContent} activeOpacity={1}>
            <View style={styles.sortModalHeader}>
              <Text style={styles.sortModalTitle}>Sort Users</Text>
              <TouchableOpacity onPress={() => setShowSortModal(false)}>
                <Ionicons name="close-circle" size={24} color="#B0BEC5" />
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
                  <TouchableOpacity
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
                        color={isSelected ? "#1A73E8" : "#64748B"}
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
                        color="#1A73E8"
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
        {/* Keyboard-aware sheet: on Android edge-to-edge (SDK 54) the window
            no longer resizes, so the keyboard would cover the lower inputs. */}
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View style={styles.modalContent} data-testid="create-user-modal">
            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Create New User</Text>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close" hitSlop={10}
                  onPress={() => setShowCreateModal(false)}
                  data-testid="close-create-modal-btn"
                >
                  <Ionicons name="close" size={24} color="#666" />
                </TouchableOpacity>
              </View>

              {isSuperAdmin && (
                <>
                  <Text style={styles.inputLabel}>Organization</Text>
                  <TouchableOpacity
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
                            : "College"}
                        </Text>
                      </View>
                    ) : (
                      <Text style={styles.orgPickerPlaceholder}>
                        Select an organization…
                      </Text>
                    )}
                    <Ionicons name="chevron-down" size={18} color="#666" />
                  </TouchableOpacity>
                </>
              )}

              {isOrgAdmin && departments.length > 0 && (
                <>
                  <Text style={styles.inputLabel}>
                    {newUser.role === "nurse" ? "Departments / Units (select one or more)" : "Department (optional)"}
                  </Text>
                  <TouchableOpacity
                    style={styles.orgPickerBtn}
                    onPress={() => { setShowCreateModal(false); setShowDeptPicker(true); }}
                    data-testid="dept-picker-btn"
                  >
                    {newUser.role === "nurse" ? (
                      <Text
                        style={[createDeptIds.length ? styles.orgPickerName : styles.orgPickerPlaceholder, { flex: 1 }]}
                        numberOfLines={2}
                      >
                        {createDeptIds.length ? deptNames(createDeptIds) : "Org-wide (no department)"}
                      </Text>
                    ) : (
                    <Text
                      style={
                        selectedDepartmentId
                          ? styles.orgPickerName
                          : styles.orgPickerPlaceholder
                      }
                    >
                      {selectedDepartmentId
                        ? departmentName(selectedDepartmentId)
                        : "Org-wide (no department)"}
                    </Text>
                    )}
                    <Ionicons name="chevron-down" size={18} color="#666" />
                  </TouchableOpacity>
                </>
              )}

              {!isOrgAdmin && myDepartmentId && (
                <View style={styles.deptInheritHint} data-testid="dept-inherit-hint">
                  <Ionicons name="business-outline" size={14} color="#546E7A" />
                  <Text style={styles.deptInheritHintText}>
                    Will be added to your department
                    {departmentName(myDepartmentId)
                      ? `: ${departmentName(myDepartmentId)}`
                      : ""}
                  </Text>
                </View>
              )}

              <View style={styles.modeToggle}>
                <TouchableOpacity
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
                <TouchableOpacity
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
                <TouchableOpacity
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
                    placeholderTextColor="#999"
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
                    placeholderTextColor="#999"
                    value={newUser.email}
                    onChangeText={(text) =>
                      setNewUser({ ...newUser, email: text })
                    }
                    keyboardType="email-address"
                    autoCapitalize="none"
                    data-testid="input-email"
                  />

                  <Text style={styles.inputLabel}>Password</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="Enter password"
                    placeholderTextColor="#999"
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

                  <TouchableOpacity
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
                      <ActivityIndicator color="#FFF" />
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
                          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Delete" hitSlop={10}
                            onPress={() => removeBulkRow(row.id)}
                            data-testid={`bulk-row-remove-${idx}`}
                          >
                            <Ionicons
                              name="trash-outline"
                              size={18}
                              color="#F44336"
                            />
                          </TouchableOpacity>
                        )}
                      </View>
                      <TextInput
                        style={styles.input}
                        placeholder="Full name"
                        placeholderTextColor="#999"
                        value={row.name}
                        onChangeText={(text) =>
                          updateBulkRow(row.id, { name: text })
                        }
                        data-testid={`bulk-row-name-${idx}`}
                      />
                      <TextInput
                        style={[styles.input, { marginTop: 8 }]}
                        placeholder="Email"
                        placeholderTextColor="#999"
                        value={row.email}
                        onChangeText={(text) =>
                          updateBulkRow(row.id, { email: text })
                        }
                        keyboardType="email-address"
                        autoCapitalize="none"
                        data-testid={`bulk-row-email-${idx}`}
                      />
                      <TouchableOpacity
                        style={styles.bulkRolePicker}
                        onPress={() => setBulkRolePickerRowId(row.id)}
                        data-testid={`bulk-row-role-${idx}`}
                      >
                        <View
                          style={[
                            styles.roleDot,
                            {
                              backgroundColor:
                                ROLE_COLORS[row.role] || "#757575",
                            },
                          ]}
                        />
                        <Text style={styles.bulkRolePickerText}>
                          {ROLE_DISPLAY[row.role] || row.role}
                        </Text>
                        <Ionicons name="chevron-down" size={16} color="#666" />
                      </TouchableOpacity>
                    </View>
                  ))}

                  <TouchableOpacity
                    style={styles.addRowBtn}
                    onPress={addBulkRow}
                    data-testid="bulk-add-row"
                  >
                    <Ionicons
                      name="add-circle-outline"
                      size={20}
                      color="#007AFF"
                    />
                    <Text style={styles.addRowBtnText}>Add Another User</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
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
                      <ActivityIndicator color="#FFF" />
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
                        color="#1565C0"
                      />
                      <Text style={styles.csvInstructionsTitle}>
                        CSV format
                      </Text>
                    </View>
                    <Text style={styles.csvInstructionsText}>
                      Columns:{" "}
                      <Text style={styles.csvMono}>
                        name, email, role
                        {isOrgAdmin && departments.length > 0 ? ", department" : ""}
                      </Text>{" "}
                      (header row required).{"\n"}
                      Role must be exactly one of:{" "}
                      <Text style={styles.csvMono}>
                        {roleOptions.map((o) => o.value).join(", ")}
                      </Text>
                      .{"\n"}
                      {isOrgAdmin && departments.length > 0 && (
                        <>
                          Department is optional — must match an existing
                          department name exactly, or leave blank for
                          org-wide.{"\n"}
                        </>
                      )}
                      Rows that don't match are flagged below and skipped on
                      create.
                    </Text>
                  </View>

                  <View style={styles.csvActionsRow}>
                    <TouchableOpacity
                      style={styles.csvActionBtn}
                      onPress={downloadCsvTemplate}
                      disabled={csvBusy || (isSuperAdmin && !selectedOrgId)}
                      data-testid="csv-download-template"
                    >
                      <Ionicons
                        name="download-outline"
                        size={18}
                        color="#007AFF"
                      />
                      <Text style={styles.csvActionBtnText}>
                        Download Template
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.csvActionBtn}
                      onPress={handleUploadCsv}
                      disabled={csvBusy || (isSuperAdmin && !selectedOrgId)}
                      data-testid="csv-upload"
                    >
                      <Ionicons
                        name="cloud-upload-outline"
                        size={18}
                        color="#007AFF"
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
                      color="#007AFF"
                      style={{ marginTop: 12 }}
                    />
                  )}

                  {csvRows.length > 0 && !csvBusy && (
                    <>
                      <View style={styles.csvSummaryRow}>
                        <Ionicons
                          name="document-text-outline"
                          size={14}
                          color="#888"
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
                                color={row.valid ? "#4CAF50" : "#F44336"}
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

                      <TouchableOpacity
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
                          <ActivityIndicator color="#FFF" />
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
        <TouchableOpacity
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
                  <TouchableOpacity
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
                      color="#666"
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.pickerItemText}>{org.name}</Text>
                      <Text style={styles.orgPickerType}>
                        {org.org_type === "clinic" ? "Clinic" : "College"}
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
        <TouchableOpacity
          style={styles.pickerOverlay}
          activeOpacity={1}
          onPress={() => { setShowDeptPicker(false); setShowCreateModal(true); }}
          data-testid="dept-picker-overlay"
        >
          <View style={styles.pickerSheet} onStartShouldSetResponder={() => true}>
            {newUser.role === "nurse" ? (
              <>
                <Text style={styles.multiPickHint}>Tap to select every department / unit this nurse works in.</Text>
                <ScrollView style={{ maxHeight: 380 }}>
                  {departments.map((d) => {
                    const on = createDeptIds.includes(d.id);
                    return (
                      <TouchableOpacity
                        key={d.id}
                        style={[styles.pickerItem, on && styles.pickerItemOn]}
                        onPress={() => setCreateDeptIds(toggleId(createDeptIds, d.id))}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: on }}
                        data-testid={`dept-picker-multi-${d.id}`}
                        testID={`dept-picker-multi-${d.id}`}
                      >
                        <Ionicons name={on ? "checkbox" : "square-outline"} size={20} color={on ? "#1565C0" : "#90A4AE"} />
                        <Text style={styles.pickerItemText}>{d.name}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
                <View style={styles.multiPickFooter}>
                  <TouchableOpacity onPress={() => setCreateDeptIds([])} data-testid="dept-picker-multi-clear">
                    <Text style={styles.multiPickClear}>Org-wide (clear)</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.multiPickDone}
                    onPress={() => { setShowDeptPicker(false); setShowCreateModal(true); }}
                    data-testid="dept-picker-multi-done"
                    testID="dept-picker-multi-done"
                  >
                    <Text style={styles.multiPickDoneText}>
                      Done{createDeptIds.length ? ` (${createDeptIds.length})` : ""}
                    </Text>
                  </TouchableOpacity>
                </View>
              </>
            ) : (
            <ScrollView style={{ maxHeight: 400 }}>
              <TouchableOpacity
                style={styles.pickerItem}
                onPress={() => {
                  setSelectedDepartmentId(null);
                  setShowDeptPicker(false);
                  setShowCreateModal(true);
                }}
                data-testid="dept-picker-option-none"
              >
                <Ionicons name="globe-outline" size={18} color="#666" />
                <Text style={styles.pickerItemText}>Org-wide (no department)</Text>
              </TouchableOpacity>
              {departments.map((d) => (
                <TouchableOpacity
                  key={d.id}
                  style={styles.pickerItem}
                  onPress={() => {
                    setSelectedDepartmentId(d.id);
                    setShowDeptPicker(false);
                    setShowCreateModal(true);
                  }}
                  data-testid={`dept-picker-option-${d.id}`}
                >
                  <Ionicons name="business-outline" size={18} color="#666" />
                  <Text style={styles.pickerItemText}>{d.name}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
            )}
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Department Picker for Edit User modal (org admin only) */}
      <Modal visible={showEditDeptPicker} animationType="fade" transparent>
        <TouchableOpacity
          style={styles.pickerOverlay}
          activeOpacity={1}
          onPress={() => { setShowEditDeptPicker(false); setShowEditModal(true); }}
          data-testid="edit-dept-picker-overlay"
        >
          <View style={styles.pickerSheet} onStartShouldSetResponder={() => true}>
            {editForm.role === "nurse" ? (
              <>
                <Text style={styles.multiPickHint}>Tap to select every department / unit this nurse works in.</Text>
                <ScrollView style={{ maxHeight: 380 }}>
                  {departments.map((d) => {
                    const on = editForm.departmentIds.includes(d.id);
                    return (
                      <TouchableOpacity
                        key={d.id}
                        style={[styles.pickerItem, on && styles.pickerItemOn]}
                        onPress={() => ((v: string[]) => setEditForm({ ...editForm, departmentIds: v }))(toggleId(editForm.departmentIds, d.id))}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: on }}
                        data-testid={`edit-dept-picker-multi-${d.id}`}
                        testID={`edit-dept-picker-multi-${d.id}`}
                      >
                        <Ionicons name={on ? "checkbox" : "square-outline"} size={20} color={on ? "#1565C0" : "#90A4AE"} />
                        <Text style={styles.pickerItemText}>{d.name}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
                <View style={styles.multiPickFooter}>
                  <TouchableOpacity onPress={() => ((v: string[]) => setEditForm({ ...editForm, departmentIds: v }))([])} data-testid="edit-dept-picker-multi-clear">
                    <Text style={styles.multiPickClear}>Org-wide (clear)</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.multiPickDone}
                    onPress={() => { setShowEditDeptPicker(false); setShowEditModal(true); }}
                    data-testid="edit-dept-picker-multi-done"
                    testID="edit-dept-picker-multi-done"
                  >
                    <Text style={styles.multiPickDoneText}>
                      Done{editForm.departmentIds.length ? ` (${editForm.departmentIds.length})` : ""}
                    </Text>
                  </TouchableOpacity>
                </View>
              </>
            ) : (
            <ScrollView style={{ maxHeight: 400 }}>
              <TouchableOpacity
                style={styles.pickerItem}
                onPress={() => {
                  setEditForm({ ...editForm, departmentId: null });
                  setShowEditDeptPicker(false);
                  setShowEditModal(true);
                }}
                data-testid="edit-dept-picker-option-none"
              >
                <Ionicons name="globe-outline" size={18} color="#666" />
                <Text style={styles.pickerItemText}>Org-wide (no department)</Text>
              </TouchableOpacity>
              {departments.map((d) => (
                <TouchableOpacity
                  key={d.id}
                  style={styles.pickerItem}
                  onPress={() => {
                    setEditForm({ ...editForm, departmentId: d.id });
                    setShowEditDeptPicker(false);
                    setShowEditModal(true);
                  }}
                  data-testid={`edit-dept-picker-option-${d.id}`}
                >
                  <Ionicons name="business-outline" size={18} color="#666" />
                  <Text style={styles.pickerItemText}>{d.name}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
            )}
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Bulk Role Picker */}
      <Modal visible={!!bulkRolePickerRowId} animationType="fade" transparent>
        <TouchableOpacity
          style={styles.pickerOverlay}
          activeOpacity={1}
          onPress={() => setBulkRolePickerRowId(null)}
          data-testid="bulk-role-picker-overlay"
        >
          <View style={styles.pickerSheet}>
            {roleOptions.map((option) => (
              <TouchableOpacity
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
                    { backgroundColor: ROLE_COLORS[option.value] || "#757575" },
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
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent} data-testid="bulk-results-modal">
            <ScrollView showsVerticalScrollIndicator={false}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>
                  {(bulkResults || []).filter((r) => r.success).length}/
                  {(bulkResults || []).length} Users Created
                </Text>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close" hitSlop={10}
                  onPress={() => setBulkResults(null)}
                  data-testid="close-bulk-results-btn"
                >
                  <Ionicons name="close" size={24} color="#666" />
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
                      color={r.success ? "#4CAF50" : "#F44336"}
                    />
                    <Text style={styles.resultName}>{r.name}</Text>
                  </View>
                  <Text style={styles.resultEmail}>{r.email}</Text>
                  {r.success ? (
                    <>
                      <View style={styles.resultPwRow}>
                        <Text style={styles.resultPw}>{r.password}</Text>
                        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Copy" hitSlop={10}
                          onPress={() =>
                            copyToClipboard(`${r.email} / ${r.password}`)
                          }
                          data-testid={`copy-credentials-${idx}`}
                        >
                          <Ionicons
                            name="copy-outline"
                            size={18}
                            color="#007AFF"
                          />
                        </TouchableOpacity>
                      </View>
                      <View style={styles.resultEmailedRow}>
                        <Ionicons
                          name={r.emailSent ? "mail" : "mail-outline"}
                          size={13}
                          color={r.emailSent ? "#4CAF50" : "#90A4AE"}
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

              <TouchableOpacity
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
        {/* Keyboard-aware sheet: on Android edge-to-edge (SDK 54) the window
            no longer resizes, so the keyboard would cover the lower inputs. */}
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View style={styles.modalContent} data-testid="edit-user-modal">
            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Edit User</Text>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close" hitSlop={10}
                  onPress={() => {
                    setShowEditModal(false);
                    setEditingUser(null);
                  }}
                  data-testid="close-edit-modal-btn"
                >
                  <Ionicons name="close" size={24} color="#666" />
                </TouchableOpacity>
              </View>

              {editingUser && (
                <View style={styles.editUserInfo}>
                  <View
                    style={[
                      styles.editAvatar,
                      {
                        backgroundColor:
                          ROLE_COLORS[editingUser.role] || "#757575",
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
              <TextInput
                style={styles.input}
                placeholder="Full Name"
                placeholderTextColor="#999"
                value={editForm.name}
                onChangeText={(text) =>
                  setEditForm({ ...editForm, name: text })
                }
                data-testid="edit-input-name"
              />

              <Text style={styles.inputLabel}>Email</Text>
              <TextInput
                style={styles.input}
                placeholder="Email"
                placeholderTextColor="#999"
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
                  <Text style={styles.inputLabel}>
                    {editForm.role === "nurse" ? "Departments / Units (select one or more)" : "Department"}
                  </Text>
                  <TouchableOpacity
                    style={styles.orgPickerBtn}
                    onPress={() => { setShowEditModal(false); setShowEditDeptPicker(true); }}
                    data-testid="edit-dept-picker-btn"
                  >
                    {editForm.role === "nurse" ? (
                      <Text
                        style={[editForm.departmentIds.length ? styles.orgPickerName : styles.orgPickerPlaceholder, { flex: 1 }]}
                        numberOfLines={2}
                      >
                        {editForm.departmentIds.length ? deptNames(editForm.departmentIds) : "Org-wide (no department)"}
                      </Text>
                    ) : (
                    <Text
                      style={
                        editForm.departmentId
                          ? styles.orgPickerName
                          : styles.orgPickerPlaceholder
                      }
                    >
                      {editForm.departmentId
                        ? departmentName(editForm.departmentId)
                        : "Org-wide (no department)"}
                    </Text>
                    )}
                    <Ionicons name="chevron-down" size={18} color="#666" />
                  </TouchableOpacity>
                </>
              )}

              <Text style={styles.inputLabel}>
                Reset Password (leave empty to keep current)
              </Text>
              <TextInput
                style={styles.input}
                placeholder="New password (optional)"
                placeholderTextColor="#999"
                value={editForm.password}
                onChangeText={(text) =>
                  setEditForm({ ...editForm, password: text })
                }
                secureTextEntry
                data-testid="edit-input-password"
              />

              <TouchableOpacity
                style={[styles.updateBtn, updating && styles.btnDisabled]}
                onPress={handleUpdateUser}
                disabled={updating}
                data-testid="submit-edit-user"
              >
                {updating ? (
                  <ActivityIndicator color="#FFF" />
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
    backgroundColor: "#F8FAFC",
  },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  headerTitle: {
    flex: 1,
    fontSize: 20,
    fontWeight: '700',
    color: '#1A202C',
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
    color: "#333",
  },
  accessDeniedSubtext: {
    fontSize: 14,
    color: "#888",
    textAlign: "center",
  },
  // Org Header Banner
  orgHeaderCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFF",
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: "#ECEFF1",
  },
  orgLogo: {
    width: 50,
    height: 50,
    borderRadius: 12,
  },
  orgLogoPlaceholder: {
    backgroundColor: "#E8F0FE",
    justifyContent: "center",
    alignItems: "center",
  },
  orgName: {
    fontSize: 18,
    fontWeight: "800",
    color: "#0A192F",
    flex: 1,
    flexWrap: "wrap",
  },
  orgMeta: {
    fontSize: 12,
    color: "#64748B",
    marginTop: 2,
    fontWeight: "600",
  },
  orgMetaDept: {
    fontSize: 12,
    color: "#1565C0",
    marginTop: 2,
    fontWeight: "600",
  },
  headerSettingsBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: "#E3F2FD",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 8,
  },
  headerAddBtnSolid: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#1A73E8",
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
    shadowColor: "#1A73E8",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
    elevation: 3,
  },
  headerAddBtnSolidText: {
    fontSize: 13,
    color: "#FFF",
    fontWeight: "800",
    marginLeft: 6,
  },

  // Onboarding Tab Cards
  tabCardsContainer: {
    flexDirection: "row",
    backgroundColor: "#FFF",
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#ECEFF1",
  },
  tabCard: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    padding: 12,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: "#E2E8F0",
    backgroundColor: "#FFF",
  },
  tabCardActiveBlue: {
    borderColor: "#1A73E8",
    shadowColor: "#1A73E8",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 3,
  },
  tabCardActiveOrange: {
    borderColor: "#FF9800",
    shadowColor: "#FF9800",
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
    backgroundColor: "#E8F0FE",
  },
  tabIconBgActiveOrange: {
    backgroundColor: "#FFF3E0",
  },
  tabIconBgInactive: {
    backgroundColor: "#F1F5F9",
  },
  tabCardLabel: {
    fontSize: 12,
    fontWeight: "700",
  },
  tabCardCount: {
    fontSize: 22,
    fontWeight: "800",
    color: "#0F172A",
    marginTop: 2,
  },
  tabCardSubtitleTrend: {
    fontSize: 11,
    fontWeight: "800",
    color: "#2E7D32",
    marginTop: 2,
  },
  tabCardSubtitleAction: {
    fontSize: 11,
    fontWeight: "800",
    color: "#E65100",
    marginTop: 2,
  },

  // Filters Scroll
  stickyControlsContainer: {
    backgroundColor: "#FFF",
  },
  filterContainer: {
    backgroundColor: "#FFF",
    borderBottomWidth: 1,
    borderBottomColor: "#ECEFF1",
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
    backgroundColor: "#F1F5F9",
  },
  filterChipActive: {
    backgroundColor: "#1A73E8",
  },
  filterChipText: {
    fontSize: 13,
    fontWeight: "700",
    color: "#64748B",
  },
  filterChipTextActive: {
    color: "#FFF",
  },

  // Search & Sort Row
  searchSortRow: {
    flexDirection: "row",
    backgroundColor: "#FFF",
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
    borderColor: "#E2E8F0",
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 44,
    backgroundColor: "#FAFAFA",
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: "#0F172A",
    fontWeight: "600",
    padding: 0,
  },
  sortBtn: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 44,
    backgroundColor: "#FFF",
  },
  sortText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#475569",
  },
  summaryLabelRow: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 2,
    backgroundColor: "#F8FAFC",
  },
  summaryCountText: {
    fontSize: 13,
    color: "#64748B",
    fontWeight: "700",
  },

  // List & Cards
  listContent: {
    paddingBottom: 90,
  },
  userCard: {
    backgroundColor: "#FFF",
    borderRadius: 20,
    padding: 12,
    marginBottom: 12,
    marginHorizontal: 16,
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.04,
    shadowRadius: 12,
    elevation: 3,
    borderWidth: 1,
    borderColor: "#E2E8F0",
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
    backgroundColor: "#FFF",
  },
  avatarStatusDot: {
    position: "absolute",
    bottom: 4,
    right: 4,
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: "#FFF",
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
    color: "#FFF",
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
    color: "#0A192F",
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
    fontSize: 11,
    fontWeight: "700",
  },
  deptBadge: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#ECEFF1",
    borderWidth: 1,
    borderColor: "#CFD8DC",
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
    color: "#546E7A",
  },
  adminBadge: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFF8E1",
    borderWidth: 1,
    borderColor: "#FFECB3",
    borderRadius: 20,
    paddingHorizontal: 8,
    paddingVertical: 3,
    gap: 4,
  },
  adminBadgeText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#B8860B",
  },
  deptInheritHint: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#ECEFF1",
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginTop: 4,
    marginBottom: 8,
    gap: 6,
  },
  deptInheritHintText: {
    fontSize: 12,
    color: "#546E7A",
    fontWeight: "600",
  },
  emailRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 6,
  },
  userEmail: {
    fontSize: 12,
    color: "#64748B",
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
    fontSize: 12,
    fontWeight: "700",
  },
  statusBullet: {
    color: "#94A3B8",
    marginHorizontal: 8,
    fontSize: 12,
  },
  statusTimeText: {
    fontSize: 12,
    color: "#64748B",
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
    backgroundColor: "#FFF",
  },
  emptyState: {
    alignItems: "center",
    padding: 48,
    gap: 12,
  },
  emptyText: {
    fontSize: 16,
    color: "#888",
  },
  fab: {
    position: "absolute",
    right: 20,
    bottom: 20,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: "#007AFF",
    justifyContent: "center",
    alignItems: "center",
    shadowColor: "#007AFF",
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
    backgroundColor: "#FFF",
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
    color: "#1A1A1A",
  },
  editUserInfo: {
    alignItems: "center",
    marginBottom: 16,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: "#F0F0F0",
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
    color: "#FFF",
    fontSize: 20,
    fontWeight: "700",
  },
  editEmail: {
    fontSize: 14,
    color: "#888",
  },
  inputLabel: {
    fontSize: 13,
    fontWeight: "600",
    color: "#555",
    marginBottom: 6,
    marginTop: 12,
  },
  input: {
    borderWidth: 1,
    borderColor: "#DDD",
    borderRadius: 10,
    padding: 12,
    fontSize: 15,
    color: "#1A1A1A",
    backgroundColor: "#FAFAFA",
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
    borderColor: "#DDD",
    backgroundColor: "#FFF",
  },
  roleOptionText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#666",
  },
  roleOptionTextActive: {
    color: "#FFF",
  },
  createBtn: {
    backgroundColor: "#007AFF",
    borderRadius: 12,
    padding: 16,
    alignItems: "center",
    marginTop: 24,
  },
  modeToggle: {
    flexDirection: "row",
    backgroundColor: "#F0F0F0",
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
    backgroundColor: "#FFF",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  modeToggleText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#888",
  },
  modeToggleTextActive: {
    color: "#007AFF",
  },
  bulkHint: {
    fontSize: 12,
    color: "#888",
    marginTop: 8,
    marginBottom: 12,
    lineHeight: 17,
  },
  bulkRow: {
    backgroundColor: "#FAFAFA",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#EAEAEA",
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
    color: "#999",
  },
  bulkRolePicker: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderColor: "#DDD",
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 8,
    backgroundColor: "#FFF",
  },
  bulkRolePickerText: {
    flex: 1,
    fontSize: 14,
    color: "#333",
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
    borderColor: "#007AFF",
    borderStyle: "dashed",
    borderRadius: 10,
    paddingVertical: 12,
    marginTop: 4,
  },
  addRowBtnText: {
    color: "#007AFF",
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
    backgroundColor: "#FFF",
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
    color: "#333",
  },
  pickerItemOn: { backgroundColor: "#E3F2FD" },
  multiPickHint: { fontSize: 12.5, color: "#607D8B", paddingHorizontal: 16, paddingTop: 8, paddingBottom: 4 },
  multiPickFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 6,
    borderTopWidth: 1,
    borderTopColor: "#ECEFF1",
  },
  multiPickClear: { fontSize: 13.5, color: "#546E7A", fontWeight: "600" },
  multiPickDone: { backgroundColor: "#1565C0", borderRadius: 8, paddingHorizontal: 18, paddingVertical: 9 },
  multiPickDoneText: { color: "#FFF", fontWeight: "700", fontSize: 14 },
  resultCard: {
    backgroundColor: "#F1F8F1",
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#C8E6C9",
    padding: 12,
    marginBottom: 8,
  },
  resultCardError: {
    backgroundColor: "#FDECEA",
    borderColor: "#F8C9C2",
  },
  resultRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  resultName: {
    fontSize: 14,
    fontWeight: "700",
    color: "#1A1A1A",
  },
  resultEmail: {
    fontSize: 12,
    color: "#666",
    marginTop: 2,
    marginLeft: 26,
  },
  resultPwRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#FFF",
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginTop: 8,
    marginLeft: 26,
  },
  resultPw: {
    fontSize: 14,
    fontFamily: "monospace",
    color: "#1A1A1A",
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
    color: "#78909C",
  },
  resultError: {
    fontSize: 12,
    color: "#C62828",
    marginTop: 4,
    marginLeft: 26,
  },
  csvInstructions: {
    backgroundColor: "#EFF6FF",
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#BBDEFB",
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
    color: "#1565C0",
  },
  csvInstructionsText: {
    fontSize: 12,
    lineHeight: 18,
    color: "#37474F",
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
    borderColor: "#007AFF",
    borderRadius: 10,
    paddingVertical: 12,
  },
  csvActionBtnText: {
    color: "#007AFF",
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
    color: "#888",
    flexShrink: 1,
  },
  csvSummaryCount: {
    fontSize: 13,
    fontWeight: "700",
    color: "#1A1A1A",
    marginTop: 4,
    marginBottom: 10,
  },
  csvTableHeader: {
    flexDirection: "row",
    backgroundColor: "#F0F0F0",
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  csvTableHeaderText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#666",
    textTransform: "uppercase",
  },
  csvTableRow: {
    borderBottomWidth: 1,
    borderBottomColor: "#F0F0F0",
    paddingHorizontal: 10,
    paddingVertical: 9,
    backgroundColor: "#FFF",
  },
  csvTableRowError: {
    backgroundColor: "#FDECEA",
  },
  csvTableRowMain: {
    flexDirection: "row",
    alignItems: "center",
  },
  csvTableCell: {
    fontSize: 12,
    color: "#333",
  },
  csvRowErrorText: {
    fontSize: 12,
    color: "#C62828",
    marginTop: 3,
  },
  orgPickerBtn: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1.5,
    borderColor: "#DDD",
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: "#FAFAFA",
  },
  orgPickerName: {
    fontSize: 14,
    fontWeight: "600",
    color: "#1A1A1A",
  },
  orgPickerType: {
    fontSize: 12,
    color: "#888",
    marginTop: 2,
  },
  orgPickerPlaceholder: {
    flex: 1,
    fontSize: 14,
    color: "#999",
  },
  orgPickerEmpty: {
    fontSize: 13,
    color: "#888",
    textAlign: "center",
    padding: 20,
  },
  orgRequiredHint: {
    fontSize: 12,
    color: "#E65100",
    marginTop: 8,
  },
  updateBtn: {
    backgroundColor: "#4CAF50",
    borderRadius: 12,
    padding: 16,
    alignItems: "center",
    marginTop: 24,
  },
  btnDisabled: {
    opacity: 0.6,
  },
  createBtnText: {
    color: "#FFF",
    fontSize: 16,
    fontWeight: "700",
  },
  sortModalContent: {
    backgroundColor: "#FFF",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 24,
    paddingBottom: 40,
    shadowColor: "#000",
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
    color: "#0A192F",
  },
  sortOptionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: "#F1F5F9",
    backgroundColor: "#FAFAFA",
  },
  sortOptionRowActive: {
    borderColor: "#1A73E8",
    backgroundColor: "#E8F0FE",
  },
  sortOptionLabel: {
    fontSize: 14,
    fontWeight: "700",
    color: "#475569",
  },
  sortOptionLabelActive: {
    color: "#1A73E8",
  },
  popoverOverlayInvisible: {
    flex: 1,
    backgroundColor: "transparent",
  },
  popoverCardAnchor: {
    position: "absolute",
    right: 16,
    width: 220,
    backgroundColor: "#FFF",
    borderRadius: 16,
    borderWidth: 2,
    borderColor: "#1A73E8",
    paddingVertical: 4,
    shadowColor: "#000",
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
    borderBottomColor: "#F1F5F9",
  },
  popoverRowText: {
    fontSize: 15,
    fontWeight: "700",
    color: "#1A73E8",
  },
});
