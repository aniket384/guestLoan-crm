import { handle, requireApiUser } from "@/lib/auth/guard";
import { implementExtension } from "@/lib/services/extensions";

export const POST = handle(async (_r: Request, { params }: { params: Promise<{ id: string }> }) => implementExtension(await requireApiUser("loans.extend_approve"), (await params).id));
