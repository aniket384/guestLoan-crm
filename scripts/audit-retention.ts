/**
 * Audit-log retention sweep.
 *   npm run audit:retention                       dry run (reads only, prints what WOULD be deleted)
 *   npm run audit:retention -- --execute --confirm-project=<project-id>
 * Against a real (non-emulator) project it additionally requires ALLOW_PRODUCTION_AUDIT_CLEANUP=yes.
 * Config: AUDIT_RETENTION_DAYS (default 730, min 90), AUDIT_RETENTION_PROTECTED_DAYS (default 2555).
 */
import { runAuditRetention } from "../src/lib/services/audit-retention";

const args = process.argv.slice(2);
const execute = args.includes("--execute");
const confirm = args.find((a) => a.startsWith("--confirm-project="))?.split("=")[1];
const project = process.env.FIREBASE_ADMIN_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || process.env.GCLOUD_PROJECT;
const emulator = !!process.env.FIRESTORE_EMULATOR_HOST;

async function main() {
  if (execute) {
    if (!project || confirm !== project) throw new Error(`Refusing to delete: pass --confirm-project=${project ?? "<project-id>"}`);
    if (!emulator && process.env.ALLOW_PRODUCTION_AUDIT_CLEANUP !== "yes") throw new Error("Refusing to delete from a real project: set ALLOW_PRODUCTION_AUDIT_CLEANUP=yes after approval");
  }
  const report = await runAuditRetention({ execute });
  console.log(JSON.stringify({ project, emulator, ...report }, null, 2));
  if (!execute) console.log("DRY RUN: nothing was deleted. Add --execute --confirm-project=<id> to apply.");
}
main().then(() => process.exit(0), (e) => { console.error(String(e.message ?? e)); process.exit(1); });
