import { handle, parseBody, requireApiUser } from "@/lib/auth/guard";
import { cancelExtension } from "@/lib/services/extensions";
import { extensionCancelSchema } from "@/lib/validators/loans";

export const POST = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const u = await requireApiUser("loans.view");
  const b = await parseBody(req, extensionCancelSchema);
  return cancelExtension(u, (await params).id, b.reason);
});
