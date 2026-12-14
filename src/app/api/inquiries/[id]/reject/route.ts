import { handle, parseBody, requireApiUser } from "@/lib/auth/guard";
import { rejectInquiry } from "@/lib/services/rejections";
import { rejectSchema } from "@/lib/validators/cases";

export const POST = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const u = await requireApiUser("application.edit");
  const b = await parseBody(req, rejectSchema);
  return rejectInquiry(u, (await params).id, b);
});
