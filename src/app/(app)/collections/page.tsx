import { requirePage } from "@/lib/page-guard";
import { can } from "@/lib/auth/permissions";
import { PageHeader } from "@/components/ui/states";
import { CollectionManager } from "./collection-manager";

export const metadata = { title: "Collection Management" };

export default async function CollectionsPage({ searchParams }: { searchParams: Promise<{ tab?: string; status?: string }> }) {
  const user = await requirePage("collections.view");
  const sp = await searchParams;
  return (
    <>
      <PageHeader title="Collection Management" description="EMI schedule, reminders, overdue accounts, defaulters and fee updates" />
      <CollectionManager
        initialTab={sp.tab ?? "emi"} initialStatus={sp.status ?? ""} isAdmin={user.role === "ADMIN"}
        perms={{ record: can(user, "collections.record_payment"), manage: can(user, "collections.manage_emi"), fees: can(user, "collections.manage_fees"), payView: can(user, "payments.view"), payVerify: can(user, "payments.verify"), payReverse: can(user, "payments.reverse"), ptp: can(user, "ptp.manage") }}
      />
    </>
  );
}
