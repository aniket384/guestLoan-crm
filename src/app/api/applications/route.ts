import { z } from "zod";
import { handle, parse, requireApiUser } from "@/lib/auth/guard";
import { listApplications } from "@/lib/services/applications";
import { pageParams } from "@/lib/services/paging";

export const GET = handle(async (req: Request) => {
  const u = await requireApiUser("application.view");
  const p = parse(z.object({ q: z.string().max(100).optional(), status: z.string().optional(), agentId: z.string().optional(), ...pageParams(100) }), Object.fromEntries(new URL(req.url).searchParams));
  return listApplications(u, p);
});
