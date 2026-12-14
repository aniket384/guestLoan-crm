import { handle, parseBody, requireApiUser } from "@/lib/auth/guard";
import { getCall, updateCall } from "@/lib/services/calls";
import { callPatchSchema } from "@/lib/validators/calls";

type Ctx = { params: Promise<{ id: string }> };

export const GET = handle(async (_req: Request, { params }: Ctx) => {
  const u = await requireApiUser("calls.view");
  return getCall(u, (await params).id);
});

/** Follow-up date and remarks only. Call status and feedback are history and are never edited. */
export const PATCH = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireApiUser("calls.manage");
  const { id } = await params;
  return updateCall(u, id, await parseBody(req, callPatchSchema));
});
