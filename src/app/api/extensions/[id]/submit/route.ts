import { handle, requireApiUser } from "@/lib/auth/guard";
import { submitExtension } from "@/lib/services/extensions";

export const POST = handle(async (_r: Request, { params }: { params: Promise<{ id: string }> }) => submitExtension(await requireApiUser("loans.extend_request"), (await params).id));
