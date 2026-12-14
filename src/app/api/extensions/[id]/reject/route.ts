import { handle, parseBody, requireApiUser } from "@/lib/auth/guard";
import { rejectExtension } from "@/lib/services/extensions";
import { extensionRejectSchema } from "@/lib/validators/loans";

export const POST = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const u = await requireApiUser("loans.extend_approve");
  const b = await parseBody(req, extensionRejectSchema);
  return rejectExtension(u, (await params).id, b.reason);
});
