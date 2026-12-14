import { z } from "zod";
import { handle, parse, requireApiUser } from "@/lib/auth/guard";
import { listExtensions } from "@/lib/services/extensions";
import { EXTENSION_STATUSES, type ExtensionStatus } from "@/lib/constants";

/** Worklist across loans. `status` is a comma-separated list (default: everything still open). */
export const GET = handle(async (req: Request) => {
  const u = await requireApiUser("loans.view");
  const q = parse(z.object({ status: z.string().max(200).optional() }), Object.fromEntries(new URL(req.url).searchParams));
  const wanted = (q.status ? q.status.split(",") : ["SUBMITTED", "UNDER_REVIEW", "APPROVED"]).map((s) => s.trim());
  const statuses = parse(z.array(z.enum(EXTENSION_STATUSES)), wanted) as ExtensionStatus[];
  return listExtensions(u, statuses);
});
