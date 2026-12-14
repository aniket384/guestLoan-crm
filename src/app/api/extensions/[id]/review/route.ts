import { handle, requireApiUser } from "@/lib/auth/guard";
import { reviewExtension } from "@/lib/services/extensions";

export const POST = handle(async (_r: Request, { params }: { params: Promise<{ id: string }> }) => reviewExtension(await requireApiUser("loans.extend_approve"), (await params).id));
