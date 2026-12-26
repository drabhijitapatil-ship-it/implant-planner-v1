/** Screw torque pages of the case summary PDF (EXPORT / PRINT).
 *  Data: GET /procedures/{id}/screw-torque/report, the same source as the server-made case report. */
export interface TorqueReportRow { fdi: string; joint: string; applied: string; recommended: string; result: string; flag: boolean; checks: string[]; notes: string[] }
export interface TorqueReportSection { key: string; title: string; prosthesis?: string | null; details: string[]; rows: TorqueReportRow[]; wrenches: string[]; cement: string[]; recorded: string[] }
export interface TorqueReport {
  sections: TorqueReportSection[];
  events: { date?: string | null; fdi: string; joint?: string; finding?: string; applied: string; recommended: string; flag: boolean; notes: string[]; wrench?: string | null; recorded_by?: string | null }[];
  loading: { fdi: string; loading_date?: string | null; label?: string | null; final_loading_date?: string | null }[];
  empty: boolean;
}

export const escapeHtml = (v: unknown): string =>
  String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const e = escapeHtml;

const CELL = 'padding:5px 6px;border:1px solid #D8D3E6;vertical-align:top;font-size:10.5px;';
const RED = 'color:#C62828;font-weight:bold;';

const table = (heads: string[], rows: string[]): string => `
  <table style="margin-top:6px;">
    <thead><tr>${heads.map((h) => `<th style="${CELL}background:#EDE7F6;text-align:left;">${h}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((r) => `<tr style="page-break-inside:avoid;">${r}</tr>`).join('')}</tbody>
  </table>`;
const td = (v: unknown, style = '') => `<td style="${CELL}${style}">${e(v || '–')}</td>`;
const small = (label: string, values: (string | null | undefined)[]): string => {
  const list = Array.from(new Set(values.filter(Boolean)));
  return list.length ? `<div style="font-size:10px;color:#555;margin-top:4px;"><strong>${label}:</strong> ${list.map(e).join('; ')}</div>` : '';
};
const card = (title: string, body: string) => `
  <div class="section">
    <div class="section-title" style="color:#4527A0;">${e(title)}</div>${body}
  </div>`;

/** `undefined` = nothing to show, `null` = the records could not be loaded (said plainly, never silently left out). */
export const buildTorquePdfHtml = (report?: TorqueReport | null): string => {
  if (report === undefined) return '';
  const divider = '<div class="stage-divider" style="background-color:#EDE7F6;color:#4527A0;">PROSTHESIS &amp; SCREW TORQUE RECORDS</div>';
  if (report === null) return `${divider}<div class="section"><p class="info-value">Screw torque records could not be loaded for this export. Please check the connection and export again.</p></div>`;
  if (report.empty) return '';

  const phases = report.sections.map((s) => card(s.title, `
    ${s.prosthesis ? `<div><strong>Prosthesis:</strong> ${e(s.prosthesis)}</div>` : ''}
    ${s.details.length ? `<div style="font-size:10px;color:#555;">${s.details.filter(Boolean).map(e).join(', ')}</div>` : ''}
    ${s.rows.length ? table(['Site', 'Screw joint', 'Applied', 'Recommended', 'Result', 'Details'], s.rows.map((r) =>
      td(r.fdi, 'font-weight:bold;') + td(r.joint) + td(r.applied, r.flag ? RED : 'font-weight:bold;') + td(r.recommended) + td(r.result, r.flag ? RED : '') + td([...r.checks, ...r.notes].join('. '))))
      : '<div style="font-size:10.5px;color:#777;margin-top:4px;">No screw torque recorded.</div>'}
    ${small('Torque wrench', s.wrenches)}${small('Cement', s.cement)}${small('Recorded by', s.recorded)}`)).join('');

  const recall = report.events.length ? card('Phase 5 - Screw Checks at Recall',
    table(['Date', 'Site', 'Screw joint', 'Finding', 'Torque', 'Details'], report.events.map((x) =>
      td(x.date) + td(x.fdi, 'font-weight:bold;') + td(x.joint) + td(x.finding, x.flag ? RED : '') + td(x.applied) + td(x.notes.join('. '))))
    + small('Torque wrench', report.events.map((x) => x.wrench)) + small('Recorded by', report.events.map((x) => x.recorded_by))) : '';

  const loading = report.loading.length ? card('Loading Dates',
    table(['Site', 'First loading', 'Loaded with', 'Final loading'], report.loading.map((x) =>
      td(x.fdi, 'font-weight:bold;') + td(x.loading_date) + td((x.label || '').replace(/^Loaded with (.)/, (_m, c) => c.toUpperCase())) + td(x.final_loading_date)))) : '';

  return `${divider}${phases}${recall}${loading}
  <div style="font-size:9.5px;color:#777;margin-bottom:16px;">Torque values are those read from the torque wrench by the clinician. Recommended values are the manufacturer's. Red marks a value outside the recommendation, a value above the insertion torque, or a complication.</div>`;
};
