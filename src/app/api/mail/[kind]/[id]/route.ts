import { z } from "zod";
import { forbidden, handle, parse, parseBody, requireApiUser } from "@/lib/auth/guard";
import { can } from "@/lib/auth/permissions";
import { recordMail } from "@/lib/services/mails";
import { mailRecordSchema } from "@/lib/validators";

export const POST = handle(async (req: Request, { params }: { params: Promise<{ kind: string; id: string }> }) => {
  const u = await requireApiUser();
  const { kind: k, id } = await params;
  const kind = parse(z.enum(["sanction", "disbursement"]), k);
  if (!can(u, `${kind}.send`)) throw forbidden("Missing permission");
  return recordMail(u, kind, id, await parseBody(req, mailRecordSchema));
});
