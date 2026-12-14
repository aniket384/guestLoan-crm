import { handle, parse, requireApiUser } from "@/lib/auth/guard";
import { listPayments } from "@/lib/services/payments";
import { paymentListQuery } from "@/lib/validators/payments";

export const GET = handle(async (req: Request) => {
  const u = await requireApiUser("payments.view");
  const { limit, offset, ...f } = parse(paymentListQuery, Object.fromEntries(new URL(req.url).searchParams));
  return listPayments(u, f, { limit, offset });
});
