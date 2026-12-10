import { z } from "zod";
import { handle, parse, requireApiUser } from "@/lib/auth/guard";
import { listDefaulters } from "@/lib/services/collections";
import { pageParams } from "@/lib/services/paging";

export const GET = handle(async (req: Request) => {
  const u = await requireApiUser("collections.view");
  const { pan, limit, offset } = parse(z.object({ pan: z.string().trim().toUpperCase().max(10).optional(), ...pageParams(100) }), Object.fromEntries(new URL(req.url).searchParams));
  return listDefaulters(u, pan, { limit, offset });
});
