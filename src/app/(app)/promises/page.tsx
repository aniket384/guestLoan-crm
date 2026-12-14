import { requirePage } from "@/lib/page-guard";
import { can } from "@/lib/auth/permissions";
import { PageHeader } from "@/components/ui/states";
import { PromiseManager } from "./promise-manager";

export const metadata = { title: "Promises to Pay" };

export default async function PromisesPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const user = await requirePage("ptp.view");
  const sp = await searchParams;
  return (
    <>
      <PageHeader title="Promises to Pay" description="Customer payment promises, follow-ups and missed promises. A promise is not a payment." />
      <PromiseManager initialStatus={sp.status ?? "PENDING"} isAdmin={user.role === "ADMIN"} canManage={can(user, "ptp.manage")} />
    </>
  );
}
