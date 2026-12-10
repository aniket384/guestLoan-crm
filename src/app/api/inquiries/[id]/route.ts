import { handle, parseBody, requireApiUser } from "@/lib/auth/guard";
import { getInquiryDetail, updateInquiry } from "@/lib/services/inquiries";
import { inquiryUpdateSchema } from "@/lib/validators";

type Ctx = { params: Promise<{ id: string }> };
export const GET = handle(async (_r: Request, { params }: Ctx) => getInquiryDetail(await requireApiUser("inquiry.view"), (await params).id));
export const PATCH = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireApiUser("inquiry.edit");
  return updateInquiry(u, (await params).id, await parseBody(req, inquiryUpdateSchema));
});
