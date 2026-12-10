import { requirePage } from "@/lib/page-guard";
import { can } from "@/lib/auth/permissions";
import { PageHeader } from "@/components/ui/states";
import { ApplicationList } from "./application-list";

export const metadata = { title: "Application Status" };

export default async function ApplicationsPage() {
  const user = await requirePage("application.view");
  return (
    <>
      <PageHeader title="Application Status" description="Processing stage of every inquiry" />
      <ApplicationList isAdmin={user.role === "ADMIN"} canEdit={can(user, "application.edit")} canApprove={can(user, "application.approve")} />
    </>
  );
}
