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
  return <InquiryDetail id={id} perms={perms} />;
}
