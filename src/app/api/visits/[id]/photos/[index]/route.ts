import { z } from "zod";
import { handle, parse, requireApiUser } from "@/lib/auth/guard";
import { getVisitPhoto } from "@/lib/services/visits";

/** Authorized streaming of a private visit photo. No public or signed URL is ever produced. */
export const GET = handle(async (_req: Request, { params }: { params: Promise<{ id: string; index: string }> }) => {
  const u = await requireApiUser("visits.view");
  const { id, index } = await params;
  const { photo, buf } = await getVisitPhoto(u, id, parse(z.coerce.number().int().min(0).max(20), index));
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": photo.contentType,
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(photo.name)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
