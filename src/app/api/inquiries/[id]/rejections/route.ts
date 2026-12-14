import { handle, requireApiUser } from "@/lib/auth/guard";
import { listRejectionHistory } from "@/lib/services/rejections";

export const GET = handle(async (_r: Request, { params }: { params: Promise<{ id: string }> }) => listRejectionHistory(await requireApiUser("inquiry.view"), (await params).id));
