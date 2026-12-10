import { requirePage } from "@/lib/page-guard";
import { can } from "@/lib/auth/permissions";
import { PageHeader } from "@/components/ui/states";
import { NewInquiryForm } from "./new-form";

export const metadata = { title: "New inquiry" };

export default async function NewInquiryPage() {
  const user = await requirePage("inquiry.create");
  return (
    <>
      <PageHeader title="New inquiry" description="Capture customer details to start an inquiry" />
      <NewInquiryForm canAssign={can(user, "inquiry.assign")} />
    </>
  );
}
