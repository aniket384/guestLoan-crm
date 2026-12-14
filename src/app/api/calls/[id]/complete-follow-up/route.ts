import { handle, parseBody, requireApiUser } from "@/lib/auth/guard";
import { completeFollowUp } from "@/lib/services/calls";
import { callFollowUpDoneSchema } from "@/lib/validators/calls";

/** Appends a new call that closes the follow-up of an earlier call (the earlier call is not edited). */
export const POST = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const u = await requireApiUser("calls.manage");
  const { id } = await params;
  return completeFollowUp(u, id, await parseBody(req, callFollowUpDoneSchema));
});
