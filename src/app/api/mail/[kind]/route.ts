import { z } from "zod";
import { forbidden, handle, parse, requireApiUser } from "@/lib/auth/guard";
import { can } from "@/lib/auth/permissions";
import { listMailQueue } from "@/lib/services/mails";
import { pageParams } from "@/lib/services/paging";

const kindSchema = z.enum(["sanction", "disbursement"]);

export const GET = handle(async (req: Request, { params }: { params: Promise<{ kind: string }> }) => {
  const u = await requireApiUser();
  const kind = parse(kindSchema, (await params).kind);
  if (!can(u, `${kind}.view`)) throw forbidden("Missing permission");
  const { limit, offset } = parse(z.object(pageParams(100)), Object.fromEntries(new URL(req.url).searchParams));
  return listMailQueue(u, kind, { limit, offset });
});
