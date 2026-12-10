import { handle, requireApiAdmin } from "@/lib/auth/guard";
import { revokeAgentSessions } from "@/lib/services/users";

/** Admin: revoke all sessions of an agent (sign out everywhere). */
export const DELETE = handle(async (_req: Request, { params }: { params: Promise<{ uid: string }> }) => {
  const admin = await requireApiAdmin();
  return revokeAgentSessions(admin, (await params).uid);
});
