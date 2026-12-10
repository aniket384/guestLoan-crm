import { handle, parseBody, requireApiUser } from "@/lib/auth/guard";
import { addRemark } from "@/lib/services/inquiries";
import { remarkSchema } from "@/lib/validators";

export const POST = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const u = await requireApiUser("inquiry.edit");
  return addRemark(u, (await params).id, (await parseBody(req, remarkSchema)).text);
});
