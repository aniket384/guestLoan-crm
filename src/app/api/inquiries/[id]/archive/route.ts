import { handle, requireApiUser } from "@/lib/auth/guard";
import { archiveInquiry } from "@/lib/services/inquiries";

type Ctx = { params: Promise<{ id: string }> };
export const POST = handle(async (_r: Request, { params }: Ctx) => archiveInquiry(await requireApiUser("inquiry.archive"), (await params).id, true));
export const DELETE = handle(async (_r: Request, { params }: Ctx) => archiveInquiry(await requireApiUser("inquiry.archive"), (await params).id, false));
