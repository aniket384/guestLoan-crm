import { handle, parseBody, requireApiAdmin } from "@/lib/auth/guard";
import { deleteAgent, updateAgent } from "@/lib/services/users";
import { agentUpdateSchema } from "@/lib/validators";

export const PATCH = handle(async (req: Request, { params }: { params: Promise<{ uid: string }> }) => {
  const admin = await requireApiAdmin();
  return updateAgent(admin, (await params).uid, await parseBody(req, agentUpdateSchema));
});
export const DELETE = handle(async (req: Request, { params }: { params: Promise<{ uid: string }> }) => {
  const admin = await requireApiAdmin();
  const unassign = new URL(req.url).searchParams.get("unassign") === "true";
  return deleteAgent(admin, (await params).uid, { unassign });
});
