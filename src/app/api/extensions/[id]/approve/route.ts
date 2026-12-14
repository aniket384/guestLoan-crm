import { handle, parseBody, requireApiUser } from "@/lib/auth/guard";
import { approveExtension } from "@/lib/services/extensions";
import { extensionApproveSchema } from "@/lib/validators/loans";

export const POST = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const u = await requireApiUser("loans.extend_approve");
  return approveExtension(u, (await params).id, await parseBody(req, extensionApproveSchema));
});
