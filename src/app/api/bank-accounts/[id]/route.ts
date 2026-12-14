import { handle, parseBody, requireApiUser } from "@/lib/auth/guard";
import { updateBankAccount } from "@/lib/services/bank";
import { bankAccountPatchSchema } from "@/lib/validators/bank";

export const PATCH = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const u = await requireApiUser("bank.manage");
  const { id } = await params;
  return updateBankAccount(u, id, await parseBody(req, bankAccountPatchSchema));
});
