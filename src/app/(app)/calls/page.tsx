import { requirePage } from "@/lib/page-guard";
import { can } from "@/lib/auth/permissions";
import { PageHeader } from "@/components/ui/states";
import { CallManager } from "./call-manager";

export const metadata = { title: "Collection Calls" };

export default async function CallsPage() {
  const user = await requirePage("calls.view");
  return (
    <>
      <PageHeader title="Collection Calls" description="Call history and follow-ups for the collection team" />
      <CallManager isAdmin={user.role === "ADMIN"} canManage={can(user, "calls.manage")} />
    </>
  );
}
