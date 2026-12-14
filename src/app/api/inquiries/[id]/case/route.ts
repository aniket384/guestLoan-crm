import { handle, parseBody, requireApiUser } from "@/lib/auth/guard";
import { changeCase, getCase } from "@/lib/services/cases";
import { caseChangeSchema } from "@/lib/validators/cases";

type Ctx = { params: Promise<{ id: string }> };
export const GET = handle(async (_r: Request, { params }: Ctx) => getCase(await requireApiUser("cases.view"), (await params).id));
export const POST = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireApiUser("cases.update_status");
  return changeCase(u, (await params).id, await parseBody(req, caseChangeSchema));
});
