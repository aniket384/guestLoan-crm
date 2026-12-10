import { z } from "zod";
import { handle, parse, requireApiUser } from "@/lib/auth/guard";
import { listDocumentQueue } from "@/lib/services/documents";
import { pageParams } from "@/lib/services/paging";

export const GET = handle(async (req: Request) => {
  const u = await requireApiUser("documents.view");
  const { filter, limit, offset } = parse(z.object({ filter: z.enum(["pending", "rejected", "all"]).default("pending"), ...pageParams(100) }), Object.fromEntries(new URL(req.url).searchParams));
  return listDocumentQueue(u, filter, { limit, offset });
});
