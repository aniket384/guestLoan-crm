import { handle, parseBody, requireApiUser } from "@/lib/auth/guard";
import { createCheque } from "@/lib/services/bank";
import { chequeCreateSchema } from "@/lib/validators/bank";

export const POST = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const u = await requireApiUser("bank.manage");
  const { id } = await params;
  return createCheque(u, id, await parseBody(req, chequeCreateSchema));
});
