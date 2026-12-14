import { handle, parseBody, requireApiUser } from "@/lib/auth/guard";
import { updatePtp } from "@/lib/services/ptp";
import { ptpUpdateSchema } from "@/lib/validators/payments";

export const PATCH = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const u = await requireApiUser("ptp.manage");
  const b = await parseBody(req, ptpUpdateSchema);
  return updatePtp(u, (await params).id, b);
});
