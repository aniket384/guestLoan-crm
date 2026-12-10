import { handle, parseBody, requireApiUser } from "@/lib/auth/guard";
import { recordCollection } from "@/lib/services/collections";
import { collectionSchema } from "@/lib/validators";

export const POST = handle(async (req: Request) => {
  const u = await requireApiUser("collections.record_payment");
  const b = await parseBody(req, collectionSchema);
  return recordCollection(u, { ...b, amountMinor: b.amount });
});
