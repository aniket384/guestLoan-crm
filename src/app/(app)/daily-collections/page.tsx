import { requirePage } from "@/lib/page-guard";
import { can } from "@/lib/auth/permissions";
import { PageHeader } from "@/components/ui/states";
import { CollectionsView } from "./collections-view";

export const metadata = { title: "Daily Collections" };

export default async function DailyCollectionsPage() {
  const user = await requirePage("collections.view");
  return (
    <>
      <PageHeader title="Daily Collections" description="Amounts collected, pending and overdue" />
      <CollectionsView isAdmin={user.role === "ADMIN"} canExport={can(user, "collections.export")} />
    </>
  );
}
