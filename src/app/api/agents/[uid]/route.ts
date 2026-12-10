import { handle, parseBody, requireApiAdmin } from "@/lib/auth/guard";
import { updateAgent } from "@/lib/services/users";
import { agentUpdateSchema } from "@/lib/validators";

export const PATCH = handle(async (req: Request, { params }: { params: Promise<{ uid: string }> }) => {
  const admin = await requireApiAdmin();
  return updateAgent(admin, (await params).uid, await parseBody(req, agentUpdateSchema));
});
