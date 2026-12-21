/**
 * Implanr Tutor — API client, types and small helpers (spec v2.1).
 * Backend: backend/tutor/routes.py, mounted at /api/tutor.
 */
import api from './api';

export type Phase = 1 | 2 | 3 | 4 | 5;

export const PHASE_NAMES: Record<number, string> = {
  1: 'Planning', 2: 'Surgery', 3: 'Healing', 4: 'Prosthetic', 5: 'Maintenance',
};

export type RuleResult = {
  rule_id: string; name: string; status: 'pass' | 'flag' | 'fail' | 'na' | 'missing_data';
  severity: 'critical' | 'major' | 'minor' | 'none'; value: string; detail: string; sources: string[]; site?: string | null;
};

export type Finding = {
  id: string; topic: string; severity: 'critical' | 'major' | 'minor'; site?: string | null; rule_ids: string[];
  question: string; read?: string; answer?: string; citations: string[]; system?: boolean;
  level2_allowed?: boolean; level3_allowed?: boolean;
};

export type AgentRun = {
  id: string; for_version: number; at: string; error?: string; summary?: string; strengths?: string[];
  additional_data_used?: { label: string; use: string }[]; missing_data?: string[]; viva?: string[];
  similar_cases?: string[]; findings?: Finding[];
  citation_check?: { removed: number; withheld: number; system_findings: number };
  faculty_note?: string; number_mismatches?: { finding: string; field: string; number: string }[];
  tool_calls?: { name: string; result_chars: number }[]; model_id?: string; prompt_version?: string;
};

export type Session = {
  phase: number; state: 'draft' | 'committed' | 'tutored' | 'signed' | 'returned'; allowed_hint_level: number;
  unlock_answers: boolean; needs_faculty: boolean; learn_note?: string; rules_hidden: boolean;
  decisions: { version: number; decision: any; rationale: string; committed_at: string }[];
  rule_runs: { version: number; rulebook_version: string; results: RuleResult[]; summary: any }[];
  agent_runs: AgentRun[]; hints_used: number; student_feedback: Record<string, { v: string; note: string }>;
  faculty_verdicts?: Record<string, { v: string; note: string }>;
  review: { grades?: { safety?: number; rationale?: number }; comment?: string; action?: string; override_reason?: string };
};

export type SchemaField = {
  key: string; label: string; type: 'text' | 'number' | 'select'; scope: 'case' | 'site';
  options?: [string, string][]; show_if?: Record<string, string>;
};

export type PhaseView = {
  phase: number; name: string; objectives: string[]; record: any; additional: any[]; known_keys: Record<string, { label: string; rule: string; unit?: string }>;
  schema: SchemaField[]; defaults: any; sites: string[]; rulebook_version: string;
  setting: { on: boolean; locked: boolean; hide_rules: boolean };
  session: Session | null; min_rationale: number;
  can: { commit: boolean; ask: boolean; review: boolean; add_data: boolean };
};

export const SEVERITY_STYLE: Record<string, { color: string; bg: string; label: string }> = {
  critical: { color: '#B71C1C', bg: '#FFEBEE', label: 'Critical' },
  major: { color: '#E65100', bg: '#FFF3E0', label: 'Major' },
  minor: { color: '#455A64', bg: '#ECEFF1', label: 'Minor' },
  none: { color: '#2E7D32', bg: '#E8F5E9', label: 'Pass' },
};

export const STATUS_STYLE: Record<string, { color: string; bg: string; label: string; icon: any }> = {
  pass: { color: '#2E7D32', bg: '#E8F5E9', label: 'Pass', icon: 'checkmark-circle' },
  flag: { color: '#E65100', bg: '#FFF3E0', label: 'Flag', icon: 'alert-circle' },
  fail: { color: '#B71C1C', bg: '#FFEBEE', label: 'Fail', icon: 'close-circle' },
  missing_data: { color: '#6A1B9A', bg: '#F3E5F5', label: 'Missing data', icon: 'help-circle' },
  na: { color: '#90A4AE', bg: '#ECEFF1', label: 'N/A', icon: 'remove-circle' },
};

export const STATE_LABEL: Record<string, string> = {
  draft: 'Not started', committed: 'Committed', tutored: 'Tutored', signed: 'Signed', returned: 'Returned',
};

export const TUTOR_ROLES = ['student', 'supervisor', 'implant_incharge', 'administrator'];

/** Students, supervisors, the Implant In-Charge and administrators in college accounts. */
export function canUseTutor(user: any): boolean {
  if (!user) return false;
  if (user.org_type === 'clinic') return false;
  return TUTOR_ROLES.includes(user.role) || !!user.is_super_admin;
}

export const tutorApi = {
  policy: () => api.get('/tutor/policy').then(r => r.data),
  savePolicy: (body: any) => api.put('/tutor/policy', body).then(r => r.data),
  inbox: () => api.get('/tutor/inbox').then(r => r.data),
  case: (id: string) => api.get(`/tutor/cases/${id}`).then(r => r.data),
  setting: (id: string, body: { on?: boolean; locked?: boolean; hide_rules?: boolean }) => api.put(`/tutor/cases/${id}/setting`, body).then(r => r.data),
  phase: (id: string, n: number): Promise<PhaseView> => api.get(`/tutor/cases/${id}/phases/${n}`).then(r => r.data),
  commit: (id: string, n: number, decision: any, rationale: string) => api.post(`/tutor/cases/${id}/phases/${n}/commit`, { decision, rationale }).then(r => r.data),
  ask: (id: string, n: number): Promise<Session> => api.post(`/tutor/cases/${id}/phases/${n}/ask`, {}, { timeout: 200000 }).then(r => r.data),
  reveal: (id: string, n: number, runId: string, fid: string, level: 2 | 3): Promise<Session> =>
    api.post(`/tutor/cases/${id}/phases/${n}/findings/${runId}/${fid}/reveal`, { level }).then(r => r.data),
  feedback: (id: string, n: number, runId: string, fid: string, verdict: string, note: string): Promise<Session> =>
    api.post(`/tutor/cases/${id}/phases/${n}/findings/${runId}/${fid}/feedback`, { verdict, note }).then(r => r.data),
  addData: (id: string, n: number, body: any) => api.post(`/tutor/cases/${id}/phases/${n}/additional`, body).then(r => r.data),
  removeData: (id: string, itemId: string) => api.delete(`/tutor/cases/${id}/additional/${itemId}`).then(r => r.data),
  review: (id: string, n: number, body: any): Promise<Session> => api.post(`/tutor/cases/${id}/phases/${n}/review`, body).then(r => r.data),
  curate: (id: string, n: number) => api.post(`/tutor/cases/${id}/phases/${n}/curate`, {}, { timeout: 200000 }).then(r => r.data),
  rulebook: (phase?: number) => api.get('/tutor/rulebook', { params: phase ? { phase } : {} }).then(r => r.data),
  editRule: (rid: string, body: any) => api.put(`/tutor/rulebook/rules/${rid}`, body).then(r => r.data),
  clearFlag: (fid: string) => api.post(`/tutor/rulebook/flags/${fid}/clear`, {}).then(r => r.data),
  evidence: () => api.get('/tutor/evidence').then(r => r.data),
  knowledge: () => api.get('/tutor/knowledge').then(r => r.data),
  addKnowledge: (body: any) => api.post('/tutor/knowledge', body).then(r => r.data),
  actKnowledge: (kid: string, body: any) => api.put(`/tutor/knowledge/${kid}`, body).then(r => r.data),
  literature: () => api.get('/tutor/literature').then(r => r.data),
  runLiterature: (body: any) => api.post('/tutor/literature/run', body, { timeout: 600000 }).then(r => r.data),
  actLiterature: (lid: string, body: any) => api.post(`/tutor/literature/proposals/${lid}`, body).then(r => r.data),
  addTopic: (body: any) => api.post('/tutor/literature/watchlist', body).then(r => r.data),
  removeTopic: (tid: string) => api.delete(`/tutor/literature/watchlist/${tid}`).then(r => r.data),
};

export function fmtDate(v?: string | null): string {
  if (!v) return '';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
