import { handle, parseBody, requireApiUser } from "@/lib/auth/guard";
import { assignAgent } from "@/lib/services/inquiries";
import { assignSchema } from "@/lib/validators";

export const POST = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const u = await requireApiUser("inquiry.assign");
  return assignAgent(u, (await params).id, (await parseBody(req, assignSchema)).agentId);
});
