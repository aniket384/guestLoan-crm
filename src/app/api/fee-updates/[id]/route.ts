import { handle, parseBody, requireApiUser } from "@/lib/auth/guard";
import { completeFeeUpdate, deleteFeeUpdate } from "@/lib/services/collections";
import { feeUpdateCompleteSchema } from "@/lib/validators";

type Ctx = { params: Promise<{ id: string }> };
export const PATCH = handle(async (req: Request, { params }: Ctx) =>
  completeFeeUpdate(await requireApiUser("collections.manage_fees"), (await params).id, await parseBody(req, feeUpdateCompleteSchema)));
export const DELETE = handle(async (_r: Request, { params }: Ctx) => deleteFeeUpdate(await requireApiUser("collections.manage_fees"), (await params).id));
