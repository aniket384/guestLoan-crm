import { z } from "zod";
import { handle, parse, parseBody, requireApiUser } from "@/lib/auth/guard";
import { createCall, listCalls } from "@/lib/services/calls";
import { pageParams } from "@/lib/services/paging";
import { isDateStr } from "@/lib/dates";
import { callCreateSchema } from "@/lib/validators/calls";

const dateStr = z.string().refine(isDateStr, "Use YYYY-MM-DD");
const query = z.object({
  inquiryId: z.string().max(128).optional(), agentId: z.string().max(128).optional(), status: z.string().max(60).optional(),
  from: dateStr.optional(), to: dateStr.optional(), mine: z.enum(["1", "0"]).optional(),
  followUp: z.enum(["due", "overdue", "upcoming", "due_or_overdue"]).optional(), ...pageParams(100),
});

export const GET = handle(async (req: Request) => {
  const u = await requireApiUser("calls.view");
  const { limit, offset, mine, ...f } = parse(query, Object.fromEntries(new URL(req.url).searchParams));
  return listCalls(u, { ...f, mine: mine === "1" }, { limit, offset });
});

export const POST = handle(async (req: Request) => {
  const u = await requireApiUser("calls.manage");
  return createCall(u, await parseBody(req, callCreateSchema));
});
