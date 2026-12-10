import { handle, requireApiUser } from "@/lib/auth/guard";

export const GET = handle(async () => {
  const u = await requireApiUser();
  return { uid: u.uid, name: u.name, email: u.email, role: u.role, permissions: u.permissions };
});
