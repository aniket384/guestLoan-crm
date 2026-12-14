import "server-only";
import { audit, db, COL } from "./base";

/**
 * Audit-log retention.
 *  - Ordinary records (inquiry edits, uploads, ...) are kept `AUDIT_RETENTION_DAYS` (default 730).
 *  - Protected records (security, access, financial, compliance) are kept `AUDIT_RETENTION_PROTECTED_DAYS`
 *    (default 2555, about 7 years) and never less than the ordinary period.
 *  - Floors that configuration cannot lower: 90 days for any record, 365 days for protected records.
 *  - Financial data itself (collections, paymentRecords, emiRecords) is never touched here.
 * The sweep is read-only unless `execute` is true, and it is idempotent: running it again finds nothing new.
 */
export const MIN_RETENTION_DAYS = 90;
export const MIN_PROTECTED_DAYS = 365;
const DAY = 86_400_000;

/** Action prefixes that are always held for the longer protected period. */
export const PROTECTED_ACTIONS = ["auth.", "agent.", "settings.", "collection.", "emi.", "payment.", "feeUpdate.", "application.status", "document.access", "audit.", "loan.", "extension.", "case.", "inquiry.reject", "inquiry.reopen", "ptp.", "visit.photo."];
export const isProtectedAction = (action: string) => PROTECTED_ACTIONS.some((p) => action.startsWith(p));

const days = (v: string | undefined, d: number) => (v && Number.isFinite(+v) && +v > 0 ? Math.floor(+v) : d);

export function retentionConfig(env: Record<string, string | undefined> = process.env) {
  const general = Math.max(MIN_RETENTION_DAYS, days(env.AUDIT_RETENTION_DAYS, 730));
  const protectedDays = Math.max(general, MIN_PROTECTED_DAYS, days(env.AUDIT_RETENTION_PROTECTED_DAYS, 2555));
  return { generalDays: general, protectedDays };
}

export type RetentionReport = {
  dryRun: boolean; generalDays: number; protectedDays: number; cutoffGeneral: string; cutoffProtected: string;
  scanned: number; eligible: number; deleted: number; keptProtected: number; byAction: Record<string, number>;
};

export async function runAuditRetention(opts: { execute?: boolean; now?: Date; batchSize?: number; maxDelete?: number; env?: Record<string, string | undefined> } = {}): Promise<RetentionReport> {
  const { generalDays, protectedDays } = retentionConfig(opts.env);
  const now = opts.now ?? new Date();
  const cutoffGeneral = new Date(now.getTime() - generalDays * DAY).toISOString();
  const cutoffProtected = new Date(now.getTime() - protectedDays * DAY).toISOString();
  const batchSize = Math.min(opts.batchSize ?? 400, 450);
  const maxDelete = opts.maxDelete ?? 50_000;
  const dryRun = !opts.execute;
  const r: RetentionReport = { dryRun, generalDays, protectedDays, cutoffGeneral, cutoffProtected, scanned: 0, eligible: 0, deleted: 0, keptProtected: 0, byAction: {} };

  let after: FirebaseFirestore.QueryDocumentSnapshot | null = null; // snapshot cursor: safe when timestamps tie
  while (r.eligible < maxDelete) {
    let q = db().collection(COL.auditLogs).where("createdAt", "<", cutoffGeneral).orderBy("createdAt", "asc").limit(batchSize);
    if (after) q = q.startAfter(after);
    const snap = await q.get();
    if (snap.empty) break;
    const doomed: FirebaseFirestore.DocumentReference[] = [];
    for (const d of snap.docs) {
      r.scanned++;
      const x = d.data() as { action?: string; createdAt?: string };
      const old = !!x.createdAt && x.createdAt < cutoffGeneral;
      const prot = isProtectedAction(String(x.action ?? "")) && !(x.createdAt && x.createdAt < cutoffProtected);
      if (!old) continue; // defensive: never delete a record without a valid old timestamp
      if (prot) { r.keptProtected++; continue; }
      doomed.push(d.ref);
      r.byAction[x.action ?? "unknown"] = (r.byAction[x.action ?? "unknown"] ?? 0) + 1;
    }
    r.eligible += doomed.length;
    if (!dryRun && doomed.length) {
      const b = db().batch();
      doomed.forEach((ref) => b.delete(ref));
      await b.commit();
      r.deleted += doomed.length;
    }
    after = snap.docs[snap.docs.length - 1];
    if (snap.docs.length < batchSize) break;
  }
  if (!dryRun && r.deleted > 0) {
    await audit({ uid: "system", name: "Retention job", role: "SYSTEM" }, "audit.retention", "auditLogs", "retention", `Removed ${r.deleted} audit records older than ${generalDays} days (protected kept ${protectedDays} days)`, { ...r, byAction: undefined });
  }
  return r;
}
