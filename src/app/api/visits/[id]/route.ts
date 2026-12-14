import { handle, parseBody, requireApiUser } from "@/lib/auth/guard";
import { getVisit, updateVisit } from "@/lib/services/visits";
import { visitPatchSchema } from "@/lib/validators/visits";

type Ctx = { params: Promise<{ id: string }> };

export const GET = handle(async (_req: Request, { params }: Ctx) => {
  const u = await requireApiUser("visits.view");
  return getVisit(u, (await params).id);
});

/** Reassign or cancel a visit. */
export const PATCH = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireApiUser("visits.assign");
  const { id } = await params;
  return updateVisit(u, id, await parseBody(req, visitPatchSchema));
});
