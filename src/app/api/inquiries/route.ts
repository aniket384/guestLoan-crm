import { handle, parse, parseBody, requireApiUser } from "@/lib/auth/guard";
import { createInquiry, listInquiries } from "@/lib/services/inquiries";
import { inquiryCreateSchema } from "@/lib/validators";
import { z } from "zod";
import { CASE_STATUSES } from "@/lib/constants";

const query = z.object({
  q: z.string().max(100).optional(), status: z.string().optional(), agentId: z.string().optional(),
  from: z.string().optional(), to: z.string().optional(), archived: z.enum(["true", "false"]).optional(),
  cursor: z.string().optional(), limit: z.coerce.number().int().min(1).max(100).optional(),
  caseStatus: z.enum(CASE_STATUSES).optional(), rejected: z.enum(["true", "false"]).optional(),
});

export const GET = handle(async (req: Request) => {
  const u = await requireApiUser("inquiry.view");
  const p = parse(query, Object.fromEntries(new URL(req.url).searchParams));
  return listInquiries(u, { ...p, archived: p.archived === "true", rejected: p.rejected === undefined ? undefined : p.rejected === "true" });
});

export const POST = handle(async (req: Request) => {
  const u = await requireApiUser("inquiry.create");
  return createInquiry(u, await parseBody(req, inquiryCreateSchema));
});
