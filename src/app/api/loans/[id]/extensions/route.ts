import { handle, parseBody, requireApiUser } from "@/lib/auth/guard";
import { createExtension, listLoanExtensions } from "@/lib/services/extensions";
import { extensionCreateSchema } from "@/lib/validators/loans";

type Ctx = { params: Promise<{ id: string }> };
export const GET = handle(async (_r: Request, { params }: Ctx) => listLoanExtensions(await requireApiUser("loans.view"), (await params).id));
export const POST = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireApiUser("loans.extend_request");
  return createExtension(u, (await params).id, await parseBody(req, extensionCreateSchema));
});
