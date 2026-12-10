import { z } from "zod";
import { pageParams } from "@/lib/services/paging";
import { handle, parse, parseBody, requireApiUser } from "@/lib/auth/guard";
import { createFeeUpdate, listFeeUpdates } from "@/lib/services/collections";
import { feeUpdateCreateSchema } from "@/lib/validators";

export const GET = handle(async (req: Request) => {
  await requireApiUser("collections.view");
  const { limit, offset } = parse(z.object(pageParams(100)), Object.fromEntries(new URL(req.url).searchParams));
  return listFeeUpdates({ limit, offset });
});
export const POST = handle(async (req: Request) => createFeeUpdate(await requireApiUser("collections.manage_fees"), await parseBody(req, feeUpdateCreateSchema)));
