import { requirePage } from "@/lib/page-guard";
import { can } from "@/lib/auth/permissions";
import { PageHeader } from "@/components/ui/states";
import { VisitManager } from "./visit-manager";

export const metadata = { title: "Field Visits" };

export default async function FieldVisitsPage() {
  const user = await requirePage("visits.view");
  return (
    <>
      <PageHeader title="Field Visits" description="Assign visits, record outcomes, photos and location" />
      <VisitManager isAdmin={user.role === "ADMIN"} perms={{ assign: can(user, "visits.assign"), record: can(user, "visits.record") }} />
    </>
  );
}
