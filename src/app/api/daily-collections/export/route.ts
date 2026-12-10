import { formatMinor } from "@/lib/money";
import { handle, parse, requireApiUser } from "@/lib/auth/guard";
import { collectionsReport, csvResponse, salesQuery } from "@/lib/services/reports";
import { SCAN_MAX } from "@/lib/services/paging";

export const GET = handle(async (req: Request) => {
  const u = await requireApiUser("collections.export");
  const d = await collectionsReport(u, parse(salesQuery, Object.fromEntries(new URL(req.url).searchParams)), { limit: SCAN_MAX, offset: 0 });
  return csvResponse(`daily-collections_${d.from}_${d.to}.csv`, ["Date", "Customer", "Amount", "Transaction ID", "Platform", "Mode", "Entered by", "Remarks"],
    d.transactions.map((c) => [c.collectedDate, c.customerName, formatMinor(c.amountMinor).replace("₹", ""), c.transactionId, c.platform, c.paymentMode, c.enteredByName, c.remarks]), d.meta.incomplete);
});
