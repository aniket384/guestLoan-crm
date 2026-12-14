import { forbidden, handle, parseBody, requireApiUser } from "@/lib/auth/guard";
import { can } from "@/lib/auth/permissions";
import { updateInquiry } from "@/lib/services/inquiries";
import { kycSchema } from "@/lib/validators/cases";

/** KYC fields (PAN, office address, residence type) live on the customer, not on the inquiry form. */
export const PATCH = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const u = await requireApiUser("inquiry.view");
  if (!can(u, "inquiry.edit") && !can(u, "documents.upload")) throw forbidden("Missing permission: inquiry.edit or documents.upload");
  return updateInquiry(u, (await params).id, { customer: await parseBody(req, kycSchema) });
});
