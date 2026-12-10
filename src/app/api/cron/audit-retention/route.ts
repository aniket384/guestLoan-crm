import { handle, ApiError } from "@/lib/auth/guard";
import { runAuditRetention } from "@/lib/services/audit-retention";

/** Cloud Scheduler job, `Authorization: Bearer $CRON_SECRET`. Deletes only when AUDIT_RETENTION_ENABLED=true; otherwise a dry run. */
export const GET = handle(async (req: Request) => {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) throw new ApiError(401, "Unauthorized");
  return runAuditRetention({ execute: process.env.AUDIT_RETENTION_ENABLED === "true" });
});
