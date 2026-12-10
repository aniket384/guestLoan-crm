import { handle, parseBody, requireApiAdmin } from "@/lib/auth/guard";
import { createAgent, listUsers } from "@/lib/services/users";
import { agentCreateSchema } from "@/lib/validators";

export const GET = handle(async () => {
  await requireApiAdmin();
  return { items: await listUsers() };
});
export const POST = handle(async (req: Request) => {
  const admin = await requireApiAdmin();
  const b = await parseBody(req, agentCreateSchema);
  return createAgent(admin, b);
});
