import { handle, requireApiUser } from "@/lib/auth/guard";
import { getChecklist } from "@/lib/services/documents";

export const GET = handle(async (_r: Request, { params }: { params: Promise<{ id: string }> }) =>
  getChecklist(await requireApiUser("documents.view"), (await params).id));
