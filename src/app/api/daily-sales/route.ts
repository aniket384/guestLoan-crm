import { handle, parse, requireApiUser } from "@/lib/auth/guard";
import { dailySales, salesPageQuery } from "@/lib/services/reports";

export const GET = handle(async (req: Request) => {
  const u = await requireApiUser("sales.view");
  const { limit, offset, ...p } = parse(salesPageQuery, Object.fromEntries(new URL(req.url).searchParams));
  return dailySales(u, p, { limit, offset });
});
