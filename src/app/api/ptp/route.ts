import { handle, parse, parseBody, requireApiUser } from "@/lib/auth/guard";
import { createPtp, listPtps } from "@/lib/services/ptp";
import { ptpCreateSchema, ptpListQuery } from "@/lib/validators/payments";

export const GET = handle(async (req: Request) => {
  const u = await requireApiUser("ptp.view");
  const { limit, offset, ...f } = parse(ptpListQuery, Object.fromEntries(new URL(req.url).searchParams));
  return listPtps(u, f, { limit, offset });
});
export const POST = handle(async (req: Request) => {
  const u = await requireApiUser("ptp.manage");
  const b = await parseBody(req, ptpCreateSchema);
  return createPtp(u, { emiId: b.emiId, ptpDate: b.ptpDate, amountMinor: b.promisedAmount, remarks: b.remarks });
});
