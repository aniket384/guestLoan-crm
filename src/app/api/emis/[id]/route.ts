import { handle, parseBody, requireApiUser } from "@/lib/auth/guard";
import { deleteEmi, emiHistory, updateEmi } from "@/lib/services/collections";
import { emiUpdateSchema } from "@/lib/validators";

type Ctx = { params: Promise<{ id: string }> };
export const GET = handle(async (_r: Request, { params }: Ctx) => ({ items: await emiHistory(await requireApiUser("collections.view"), (await params).id) }));
export const PATCH = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireApiUser("collections.manage_emi");
  const b = await parseBody(req, emiUpdateSchema);
  return updateEmi(u, (await params).id, { dueDate: b.dueDate, amountMinor: b.amount, installmentNo: b.installmentNo });
});
export const DELETE = handle(async (_r: Request, { params }: Ctx) => deleteEmi(await requireApiUser("collections.manage_emi"), (await params).id));
