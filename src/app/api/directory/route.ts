import { handle, requireApiUser } from "@/lib/auth/guard";
import { agentDirectory } from "@/lib/services/users";
import { can } from "@/lib/auth/permissions";
import { forbidden } from "@/lib/auth/guard";

/** Agent names for assignment/filter dropdowns. Admins and agents allowed to assign only. */
export const GET = handle(async () => {
  const u = await requireApiUser();
  if (!can(u, "inquiry.assign") && u.role !== "ADMIN") throw forbidden();
  return { items: await agentDirectory() };
});
