import { handle, parse, requireApiUser } from "@/lib/auth/guard";
import { collectionsReport, salesPageQuery } from "@/lib/services/reports";

export const GET = handle(async (req: Request) => {
  const u = await requireApiUser("collections.view");
  const { limit, offset, ...p } = parse(salesPageQuery, Object.fromEntries(new URL(req.url).searchParams));
  return collectionsReport(u, p, { limit, offset });
});
