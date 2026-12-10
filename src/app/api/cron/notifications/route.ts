import { handle, ApiError } from "@/lib/auth/guard";
import { generateNotifications } from "@/lib/services/notifications";

/** Call from Cloud Scheduler / Vercel Cron with `Authorization: Bearer $CRON_SECRET`. */
export const GET = handle(async (req: Request) => {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) throw new ApiError(401, "Unauthorized");
  return generateNotifications(true);
});
