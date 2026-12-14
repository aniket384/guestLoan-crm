import { badRequest, handle, requireApiUser } from "@/lib/auth/guard";
import { authorizeProof, uploadProof } from "@/lib/services/payments";

type Ctx = { params: Promise<{ id: string }> };

/** Attach proof (multipart `file`). Only the person who recorded the payment (or an admin) may attach. */
export const POST = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireApiUser("collections.record_payment");
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) throw badRequest("file is required");
  return uploadProof(u, (await params).id, file);
});

/** Authorised streaming of the private proof file. No public or signed URLs are exposed. */
export const GET = handle(async (_r: Request, { params }: Ctx) => {
  const u = await requireApiUser("payments.view");
  const { file, buf } = await authorizeProof(u, (await params).id);
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": file.contentType,
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
