import { requirePage } from "@/lib/page-guard";
import { can } from "@/lib/auth/permissions";
import { PageHeader } from "@/components/ui/states";
import { LoanList } from "./loan-list";

export const metadata = { title: "Loans" };

export default async function LoansPage() {
  const user = await requirePage("loans.view");
  return (
    <>
      <PageHeader title="Loans" description="Disbursed loans, repayment schedules and extension requests. Create a loan from an approved inquiry." />
      <LoanList canApprove={can(user, "loans.extend_approve")} />
    </>
  );
}
