import { z } from "zod";
import { forbidden, handle, parse, requireApiUser } from "@/lib/auth/guard";
import { can } from "@/lib/auth/permissions";
import { authorizeFile } from "@/lib/services/documents";

const q = z.object({ inquiryId: z.string().min(1), itemKey: z.string().min(1), index: z.coerce.number().int().min(0), download: z.enum(["1", "0"]).optional() });

/** Authorized streaming of a private file. No public/signed URLs are ever exposed. */
export const GET = handle(async (req: Request) => {
  const u = await requireApiUser(); // authenticate before looking at any input
  const p = parse(q, Object.fromEntries(new URL(req.url).searchParams));
  if (!can(u, p.download === "1" ? "documents.download" : "documents.view")) throw forbidden("Missing permission");
  const { file, buf } = await authorizeFile(u, p.inquiryId, p.itemKey, p.index);
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": file.contentType,
      "Content-Disposition": `${p.download === "1" ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
