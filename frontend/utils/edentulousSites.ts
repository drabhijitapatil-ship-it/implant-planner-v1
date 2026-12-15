/**
 * Per-tooth Edentulous Site findings captured in Phase 1.
 *
 * When two or more missing teeth are marked, the Phase 1 form switches from
 * the single flat fields (occlusocervical_height / mesiodistal_space /
 * ridge_contour …) to per-tooth inputs stored in:
 *   • edentulous_site_measurements[tooth] = { oc, md }
 *       – oc on every tooth; md on the singleton tooth, or on the cluster
 *         leader for adjacent missing teeth (shared span).
 *   • clinical_exam_per_site[leader] = { ridge_contour, soft_tissue_thickness,
 *       keratinized_mucosa }
 * This helper turns those maps back into one row per site for read-only views.
 */
import { findMissingRuns, clusterLeader } from "./implantValidation";
import { isExtractionSite } from "../constants/sitePlan";

export type EdentulousSiteRow = {
  /** Teeth in this site (one tooth, or an adjacent missing run). */
  teeth: string[];
  /** "36" or "35–36". */
  label: string;
  /** Tooth to be extracted (Immediate / PET) — socket findings live in the Site Plan. */
  socket: boolean;
  /** Mesiodistal space / span (mm) for the site. */
  md: string;
  /** Occlusocervical height per tooth. */
  oc: Array<{ tooth: string; value: string }>;
  ridge_contour: string;
  soft_tissue_thickness: string;
  keratinized_mucosa: string;
};

const str = (v: any) => (v === undefined || v === null ? "" : String(v).trim());

export function buildEdentulousSiteRows(procedure: any): EdentulousSiteRow[] {
  const meas = (procedure?.edentulous_site_measurements || {}) as Record<string, any>;
  const perSite = (procedure?.clinical_exam_per_site || {}) as Record<string, any>;
  const missing: string[] = Array.isArray(procedure?.missing_teeth) ? procedure.missing_teeth : [];
  const sitePlan = (procedure?.site_plan || {}) as Record<string, any>;
  // Include any tooth that carries data even if it is no longer in missing_teeth.
  const teeth = Array.from(new Set([...missing, ...Object.keys(meas), ...Object.keys(perSite)]));
  const isSocket = (t: string) => isExtractionSite(sitePlan[t]?.site_type);
  // Same grouping as the Phase 1 form: adjacent healed/ridge teeth share a
  // site; extraction-socket teeth are always their own site.
  const groups: string[][] = [
    ...findMissingRuns(teeth.filter((t) => !isSocket(t))).map((r) => r.positions),
    ...findMissingRuns(teeth.filter(isSocket)).flatMap((r) => r.positions.map((t) => [t])),
  ];
  const rows: EdentulousSiteRow[] = [];
  for (const positions of groups) {
    const leader = clusterLeader(positions) || positions[0];
    const site = perSite[leader] || {};
    const row: EdentulousSiteRow = {
      teeth: positions,
      label: positions.length > 1 ? `${positions[0]}–${positions[positions.length - 1]}` : positions[0],
      socket: isSocket(leader),
      md: str(meas[leader]?.md),
      oc: positions
        .map((t) => ({ tooth: t, value: str(meas[t]?.oc) }))
        .filter((o) => !!o.value),
      ridge_contour: str(site.ridge_contour),
      soft_tissue_thickness: str(site.soft_tissue_thickness),
      keratinized_mucosa: str(site.keratinized_mucosa),
    };
    if (row.md || row.oc.length || row.ridge_contour || row.soft_tissue_thickness || row.keratinized_mucosa) {
      rows.push(row);
    }
  }
  return rows;
}

/** One-line summary of a site, e.g. "OC 7 mm · MD 9 mm · Ridge Normal". */
export function edentulousSiteSummary(r: EdentulousSiteRow): string {
  const parts: string[] = [];
  if (r.socket) parts.push("Extraction socket");
  if (r.oc.length === 1 && r.teeth.length === 1) parts.push(`Occlusocervical ${r.oc[0].value} mm`);
  else if (r.oc.length) parts.push(`Occlusocervical ${r.oc.map((o) => `${o.tooth}: ${o.value} mm`).join(", ")}`);
  if (r.md) parts.push(`${r.teeth.length > 1 ? "Mesiodistal span" : "Mesiodistal"} ${r.md} mm`);
  if (r.ridge_contour) parts.push(`Ridge ${r.ridge_contour}`);
  if (r.soft_tissue_thickness) parts.push(`Soft tissue ${r.soft_tissue_thickness}`);
  if (r.keratinized_mucosa) parts.push(`Keratinized mucosa ${r.keratinized_mucosa}`);
  return parts.join(" · ");
}
