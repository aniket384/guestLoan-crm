import { z } from "zod";
import { badRequest, handle, parseBody, requireApiUser } from "@/lib/auth/guard";
import { removeFile, reviewItem, uploadDocument } from "@/lib/services/documents";
import { docReviewSchema } from "@/lib/validators";

type Ctx = { params: Promise<{ id: string; itemKey: string }> };

/** multipart upload */
export const POST = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireApiUser("documents.upload");
  const { id, itemKey } = await params;
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) throw badRequest("file is required");
  return uploadDocument(u, id, itemKey, file);
});

/** verify / reject / request re-upload */
export const PATCH = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireApiUser("documents.verify");
  const { id, itemKey } = await params;
  const b = await parseBody(req, docReviewSchema);
  return reviewItem(u, id, itemKey, b.action, b.reason);
});

export const DELETE = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireApiUser("documents.upload");
  const { id, itemKey } = await params;
  const index = z.coerce.number().int().min(0).parse(new URL(req.url).searchParams.get("index"));
  return removeFile(u, id, itemKey, index);
});
