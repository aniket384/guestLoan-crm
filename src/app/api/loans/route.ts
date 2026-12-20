import { z } from "zod";
import { handle, parse, parseBody, requireApiUser } from "@/lib/auth/guard";
import { createLoan, listLoans } from "@/lib/services/loans";
import { pageParams } from "@/lib/services/paging";
import { loanCreateSchema } from "@/lib/validators/loans";

export const GET = handle(async (req: Request) => {
  const u = await requireApiUser("loans.view");
  const p = parse(z.object({ q: z.string().max(100).optional(), status: z.enum(["ACTIVE", "CLOSED", "FRESH", "RELOAN", "EXTEND"]).optional(), inquiryId: z.string().max(60).optional(), ...pageParams(100) }), Object.fromEntries(new URL(req.url).searchParams));
  return listLoans(u, p);
});
export const POST = handle(async (req: Request) => {
  const u = await requireApiUser("loans.manage");
  return createLoan(u, await parseBody(req, loanCreateSchema));
});
