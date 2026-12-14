import { handle, parseBody, requireApiUser } from "@/lib/auth/guard";
import { recordVisit } from "@/lib/services/visits";
import { visitRecordSchema } from "@/lib/validators/visits";

export const POST = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const u = await requireApiUser("visits.record");
  const { id } = await params;
  return recordVisit(u, id, await parseBody(req, visitRecordSchema));
});
