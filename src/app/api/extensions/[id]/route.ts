import { handle, parseBody, requireApiUser } from "@/lib/auth/guard";
import { getExtensionDetail, updateDraft } from "@/lib/services/extensions";
import { extensionUpdateSchema } from "@/lib/validators/loans";

type Ctx = { params: Promise<{ id: string }> };
export const GET = handle(async (_r: Request, { params }: Ctx) => getExtensionDetail(await requireApiUser("loans.view"), (await params).id));
export const PATCH = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireApiUser("loans.extend_request");
  return updateDraft(u, (await params).id, await parseBody(req, extensionUpdateSchema));
});
