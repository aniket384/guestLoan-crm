import { handle, parseBody, requireApiUser } from "@/lib/auth/guard";
import { rejectPayment } from "@/lib/services/payments";
import { paymentReasonSchema } from "@/lib/validators/payments";

export const POST = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const u = await requireApiUser("payments.verify");
  const b = await parseBody(req, paymentReasonSchema);
  return rejectPayment(u, (await params).id, b.reason);
});
