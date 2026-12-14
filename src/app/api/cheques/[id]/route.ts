import { handle, parseBody, requireApiUser } from "@/lib/auth/guard";
import { updateCheque } from "@/lib/services/bank";
import { chequePatchSchema } from "@/lib/validators/bank";

/** Edit details or move the status (Held → Presented → Cleared | Returned). Cheques are never deleted. */
export const PATCH = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const u = await requireApiUser("bank.manage");
  const { id } = await params;
  return updateCheque(u, id, await parseBody(req, chequePatchSchema));
});
