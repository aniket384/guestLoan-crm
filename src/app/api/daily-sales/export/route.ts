import { handle, parse, requireApiUser } from "@/lib/auth/guard";
import { csvResponse, dailySales, salesQuery } from "@/lib/services/reports";
import { SCAN_MAX } from "@/lib/services/paging";

export const GET = handle(async (req: Request) => {
  const u = await requireApiUser("sales.export");
  const p = parse(salesQuery, Object.fromEntries(new URL(req.url).searchParams));
  const d = await dailySales(u, p, { limit: SCAN_MAX, offset: 0 });
  return csvResponse(`daily-sales_${d.from}_${d.to}.csv`, ["Inquiry ID", "Customer", "Status", "Agent", "Created date"], d.items.map((i) => [i.inquiryNo, i.customerName, i.status, i.assignedAgentName ?? "", i.createdDate]), d.meta.incomplete);
});
