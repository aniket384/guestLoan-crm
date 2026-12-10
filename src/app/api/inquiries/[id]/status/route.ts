import { handle, parseBody, requireApiUser } from "@/lib/auth/guard";
import { changeStatus, getApplication } from "@/lib/services/applications";
import { statusSchema } from "@/lib/validators";

type Ctx = { params: Promise<{ id: string }> };
export const GET = handle(async (_r: Request, { params }: Ctx) => getApplication(await requireApiUser("application.view"), (await params).id));
export const POST = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireApiUser("application.edit");
  const b = await parseBody(req, statusSchema);
  return changeStatus(u, (await params).id, b.status, b.remarks);
});
