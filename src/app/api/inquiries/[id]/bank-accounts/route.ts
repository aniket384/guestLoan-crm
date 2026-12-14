import { handle, parseBody, requireApiUser } from "@/lib/auth/guard";
import { createBankAccount, listBankAccounts } from "@/lib/services/bank";
import { bankAccountCreateSchema } from "@/lib/validators/bank";

type Ctx = { params: Promise<{ id: string }> };

/** Accounts (masked unless bank.view_full) with their cheques. */
export const GET = handle(async (_req: Request, { params }: Ctx) => {
  const u = await requireApiUser("bank.view");
  return listBankAccounts(u, (await params).id);
});
export const POST = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireApiUser("bank.manage");
  const { id } = await params;
  return createBankAccount(u, id, await parseBody(req, bankAccountCreateSchema));
});
