import { handle, requireApiUser } from "@/lib/auth/guard";
import { verifyPayment } from "@/lib/services/payments";

export const POST = handle(async (_r: Request, { params }: { params: Promise<{ id: string }> }) => verifyPayment(await requireApiUser("payments.verify"), (await params).id));
