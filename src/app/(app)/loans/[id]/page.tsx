import { requirePage } from "@/lib/page-guard";
import { can } from "@/lib/auth/permissions";
import { LoanDetail } from "./loan-detail";

export const metadata = { title: "Loan details" };

export default async function LoanPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage("loans.view");
  const { id } = await params;
  return <LoanDetail id={id} userId={user.uid} perms={{ admin: user.role === "ADMIN", extendRequest: can(user, "loans.extend_request"), extendApprove: can(user, "loans.extend_approve") }} />;
}
