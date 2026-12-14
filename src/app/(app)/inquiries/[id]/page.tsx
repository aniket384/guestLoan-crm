import { requirePage } from "@/lib/page-guard";
import { can } from "@/lib/auth/permissions";
import { InquiryDetail } from "./inquiry-detail";

export const metadata = { title: "Inquiry details" };

export default async function InquiryPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage("inquiry.view");
  const { id } = await params;
  const perms = {
    edit: can(user, "inquiry.edit"), assign: can(user, "inquiry.assign"), archive: can(user, "inquiry.archive"),
    docView: can(user, "documents.view"), docUpload: can(user, "documents.upload"), docDownload: can(user, "documents.download"), docVerify: can(user, "documents.verify"),
    appView: can(user, "application.view"), appEdit: can(user, "application.edit"), appApprove: can(user, "application.approve"),
    colView: can(user, "collections.view"), manageEmi: can(user, "collections.manage_emi"), recordPayment: can(user, "collections.record_payment"),
    admin: user.role === "ADMIN",
  };
  const xperms = {
    admin: user.role === "ADMIN",
    ptpView: can(user, "ptp.view"), ptpManage: can(user, "ptp.manage"), callsView: can(user, "calls.view"), callsManage: can(user, "calls.manage"),
    visitsView: can(user, "visits.view"), visitsAssign: can(user, "visits.assign"), visitsRecord: can(user, "visits.record"),
    casesView: can(user, "cases.view"), caseUpdate: can(user, "cases.update_status"), caseApprove: can(user, "cases.approve"),
    bankView: can(user, "bank.view"), bankManage: can(user, "bank.manage"), bankViewFull: can(user, "bank.view_full"),
    loansView: can(user, "loans.view"), loansManage: can(user, "loans.manage"), extendRequest: can(user, "loans.extend_request"), extendApprove: can(user, "loans.extend_approve"),
    payView: can(user, "payments.view"), payVerify: can(user, "payments.verify"), payReverse: can(user, "payments.reverse"),
    appEdit: can(user, "application.edit"), appApprove: can(user, "application.approve"),
  };
  return <InquiryDetail id={id} perms={perms} xperms={xperms} />;
}
