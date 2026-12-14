import { z } from "zod";
import { handle, parse, parseBody, requireApiUser } from "@/lib/auth/guard";
import { createEmis, listEmis } from "@/lib/services/collections";
import { emiCreateSchema } from "@/lib/validators";

const q = z.object({
  status: z.enum(["upcoming", "due_today", "overdue", "paid", "open", "part_paid", "new_ptp"]).optional(), agentId: z.string().optional(), inquiryId: z.string().optional(),
  from: z.string().optional(), to: z.string().optional(), cursor: z.string().optional(), limit: z.coerce.number().int().min(1).max(100).optional(),
});
export const GET = handle(async (req: Request) => {
  const u = await requireApiUser("collections.view");
  return listEmis(u, parse(q, Object.fromEntries(new URL(req.url).searchParams)));
});
export const POST = handle(async (req: Request) => {
  const u = await requireApiUser("collections.manage_emi");
  const b = await parseBody(req, emiCreateSchema);
  return createEmis(u, { ...b, amountMinor: b.amount });
});
