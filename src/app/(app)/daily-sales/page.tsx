import { requirePage } from "@/lib/page-guard";
import { can } from "@/lib/auth/permissions";
import { PageHeader } from "@/components/ui/states";
import { SalesView } from "./sales-view";

export const metadata = { title: "Daily Sales" };

export default async function DailySalesPage() {
  const user = await requirePage("sales.view");
  return (
    <>
      <PageHeader title="Daily Sales" description="Inquiries created, by agent and status" />
      <SalesView isAdmin={user.role === "ADMIN"} canExport={can(user, "sales.export")} />
    </>
  );
}
