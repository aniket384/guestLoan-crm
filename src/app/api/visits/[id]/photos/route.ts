import { badRequest, handle, requireApiUser } from "@/lib/auth/guard";
import { addVisitPhoto } from "@/lib/services/visits";

/** multipart upload, one image per request (max 5 per visit). Stored in private storage only. */
export const POST = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const u = await requireApiUser("visits.record");
  const { id } = await params;
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) throw badRequest("file is required");
  return addVisitPhoto(u, id, file);
});
