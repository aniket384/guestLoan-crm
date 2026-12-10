import { z } from "zod";
import { handle, parseBody, requireApiUser } from "@/lib/auth/guard";
import { generateNotifications, listNotifications, markRead } from "@/lib/services/notifications";

export const GET = handle(async () => {
  const u = await requireApiUser();
  await generateNotifications();
  return listNotifications(u);
});
export const POST = handle(async (req: Request) => {
  const u = await requireApiUser();
  const b = await parseBody(req, z.object({ ids: z.union([z.array(z.string()), z.literal("all")]) }));
  return markRead(u, b.ids);
});
