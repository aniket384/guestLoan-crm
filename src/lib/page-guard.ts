import "server-only";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { can, isAdmin } from "@/lib/auth/permissions";

/** Server-side page authorization. Redirects to /forbidden when permission is missing. */
export async function requirePage(perm?: string | null, opts?: { admin?: boolean }) {
  const user = await requireUser();
  if (opts?.admin && !isAdmin(user)) redirect("/forbidden");
  if (perm && !can(user, perm)) redirect("/forbidden");
  return user;
}
