import { z } from "zod";
import { handle, parse, parseBody, requireApiUser } from "@/lib/auth/guard";
import { assignVisit, listVisits } from "@/lib/services/visits";
import { pageParams } from "@/lib/services/paging";
import { VISIT_STATUSES } from "@/lib/constants";
import { isDateStr } from "@/lib/dates";
import { visitAssignSchema } from "@/lib/validators/visits";

const dateStr = z.string().refine(isDateStr, "Use YYYY-MM-DD");
const query = z.object({
  status: z.enum(VISIT_STATUSES).optional(), agentId: z.string().max(128).optional(), inquiryId: z.string().max(128).optional(),
  from: dateStr.optional(), to: dateStr.optional(), ...pageParams(100),
});

export const GET = handle(async (req: Request) => {
  const u = await requireApiUser("visits.view");
  const { limit, offset, ...f } = parse(query, Object.fromEntries(new URL(req.url).searchParams));
  return listVisits(u, f, { limit, offset });
});

export const POST = handle(async (req: Request) => {
  const u = await requireApiUser("visits.assign");
  return assignVisit(u, await parseBody(req, visitAssignSchema));
});
