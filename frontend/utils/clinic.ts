/**
 * Dental Clinic accounts (UI/UX plan item 22): labels and menus only.
 *
 * 1. Roles. The server stores clinic roles under their own names. Screens test
 *    for the college names, so `asAppUser` gives the signed-in user the
 *    matching one and keeps the original in `staff_role` for display. The
 *    server does the same mapping (CLINIC_ROLE_MAP), and it decides access.
 * 2. Words. `term("Supervisor approval")` returns "Dentist approval" in a
 *    clinic and the text unchanged in a college. tt`...${name}...` does the same
 *    for templates, leaving the inserted values alone. Use them on text written
 *    in the app, never on names, notes or anything else a person typed.
 *
 * Approval steps, permissions and saved values are the same for both.
 */
export const CLINIC_ROLE_MAP: Record<string, string> = {
  chief_dentist: 'implant_incharge',
  dentist: 'supervisor',
  dental_assistant: 'nurse',
};

const CLINIC_ROLE_LABEL: Record<string, string> = {
  chief_dentist: 'Chief Dentist',
  dentist: 'Dentist',
  dental_assistant: 'Dental Assistant',
};

/** College name for a role, whichever kind of account it came from. */
export const appRole = (role?: string | null): string => (role && CLINIC_ROLE_MAP[role]) || role || '';

let clinic = false;
export const isClinic = () => clinic;
export function setClinicMode(on: boolean) { clinic = on; }

/** Call wherever a user arrives from the server or the device cache. */
export function asAppUser<T extends { role: string; org_type?: string | null } | null>(u: T): T {
  if (!u) { setClinicMode(false); return u; }
  // Older servers leave org_type out of the login reply; the role still tells.
  const inClinic = u.org_type === 'clinic' || (!u.org_type && !!CLINIC_ROLE_MAP[u.role]);
  setClinicMode(inClinic);
  if (!CLINIC_ROLE_MAP[u.role]) return u;
  return { ...u, role: CLINIC_ROLE_MAP[u.role], staff_role: u.role, org_type: 'clinic' };
}

/** What to call this person's role on screen, or null for college roles. */
export const clinicRoleLabel = (role?: string | null): string | null => {
  if (!role) return null;
  if (CLINIC_ROLE_LABEL[role]) return CLINIC_ROLE_LABEL[role];
  if (!clinic) return null;
  const own = Object.keys(CLINIC_ROLE_MAP).find((k) => CLINIC_ROLE_MAP[k] === role);
  return own ? CLINIC_ROLE_LABEL[own] : null;
};

// Longest phrases first. The plural "s" is carried over.
const RULES: [RegExp, string][] = [
  [/\ban (?=(?:implant )?in-?charge\b)/gi, 'a '],
  [/\bimplant in-?charge(s?)\b/gi, 'chief dentist$1'],
  [/\bin-?charge(s?)\b(?!\s+of\b)/gi, 'chief dentist$1'],
  [/\b(?:pg|postgraduate) students?\b/gi, 'treating dentist'],
  [/\bpostgraduate(s?)\b/gi, 'treating dentist$1'],
  [/\bstudent(s?)\b/gi, 'treating dentist$1'],
  [/\b(?:supervisor|instructor)(s?)\b/gi, 'dentist$1'],
  [/\bfaculty members?\b/gi, 'dentist'],
  [/\bfaculty\b/gi, 'dentists'],
  [/\bnurse(s?)\b/gi, 'dental assistant$1'],
  [/\bdental college(s?)\b/gi, 'dental clinic$1'],
  [/\b(?:department|college|institution|institute)(s?)\b/gi, 'clinic$1'],
];

function matchCase(from: string, to: string): string {
  const letters = from.replace(/[^A-Za-z]/g, '');
  if (letters.length > 1 && letters === letters.toUpperCase()) return to.toUpperCase();
  if (/^[A-Z]/.test(from)) {
    // "Implant In-Charge" -> "Chief Dentist"; "Student submits" -> "Treating dentist submits"
    const title = /[\s-][A-Z]/.test(from);
    return title || !to.includes(' ') ? to.replace(/\b[a-z]/g, (c) => c.toUpperCase()) : to[0].toUpperCase() + to.slice(1);
  }
  return to;
}

export function toClinicWords(text: string): string {
  let out = text;
  for (const [re, to] of RULES) out = out.replace(re, (m, s) => matchCase(m, to.replace('$1', typeof s === 'string' ? s.toLowerCase() : '')));
  // "Dentist or Chief Dentist or Dentist" and "Dentist / Dentist" read badly.
  return out.replace(/\b(Dentists?)(\s*(?:\/|&|,|or|and)\s*)\1\b/gi, '$1');
}

export function term(text: string): string {
  return clinic ? toClinicWords(text) : text;
}

export function tt(parts: TemplateStringsArray, ...values: any[]): string {
  let out = '';
  parts.forEach((p, i) => { out += term(p) + (i < values.length ? String(values[i]) : ''); });
  return out;
}

/** Messages composed by the server contain names, so only the role titles that
 *  cannot be mistaken for one are changed. */
export function serverTerm(text: string): string {
  if (!clinic || !text) return text;
  return text
    .replace(/\ban (?=Implant In-?Charge\b)/gi, 'a ')
    .replace(/\bImplant In-?Charge\b/g, 'Chief Dentist')
    .replace(/\b(as|by|your|the|awaiting) (Instructor|Supervisor)\b/gi, (_m, w) => `${w} Dentist`);
}
