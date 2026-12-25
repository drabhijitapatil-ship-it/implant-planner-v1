/** Is the case's latest follow-up visit waiting for this person? Uses the
 *  current Phase 5 team; cases never handed over keep their treating team. */
export function followupWaitsFor(p: any, uid?: string | null): boolean {
  if (!uid || !p || p.status !== 'completed') return false;
  const last = (p.followups || [])[(p.followups || []).length - 1];
  if (!last) return false;
  const m = p.maintenance || {};
  const clinician = String(m.clinician_id || p.supervisor_id || '');
  const incharge = String(m.incharge_id || p.implant_incharge_id || '');
  if (last.status === 'pending_supervisor') return clinician === uid;
  if (last.status === 'pending_incharge') return incharge === uid;
  // Returned for correction: whoever does the visits now.
  if (last.status === 'rejected') return String(('pg_id' in m ? m.pg_id || clinician : p.student_id || clinician) || '') === uid;
  return false;
}
