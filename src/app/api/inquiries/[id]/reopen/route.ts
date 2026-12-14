import { handle, parseBody, requireApiAdmin } from "@/lib/auth/guard";
import { reopenInquiry } from "@/lib/services/rejections";
import { reopenSchema } from "@/lib/validators/cases";

export const POST = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const u = await requireApiAdmin();
  const b = await parseBody(req, reopenSchema);
  return reopenInquiry(u, (await params).id, b.reason);
});
