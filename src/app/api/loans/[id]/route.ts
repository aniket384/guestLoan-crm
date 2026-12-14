import { handle, requireApiUser } from "@/lib/auth/guard";
import { getLoanDetail } from "@/lib/services/loans";

export const GET = handle(async (_r: Request, { params }: { params: Promise<{ id: string }> }) => getLoanDetail(await requireApiUser("loans.view"), (await params).id));
