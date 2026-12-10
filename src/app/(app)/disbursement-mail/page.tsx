import { requirePage } from "@/lib/page-guard";
import { can } from "@/lib/auth/permissions";
import { getSettings } from "@/lib/services/settings";
import { PageHeader } from "@/components/ui/states";
import { MailQueue } from "@/components/crm/mail-queue";
import { MAIL_LABEL } from "@/lib/mail-templates";

export const metadata = { title: MAIL_LABEL.disbursement };

export default async function Page() {
  const user = await requirePage("disbursement.view");
  const s = await getSettings();
  return (
    <>
      <PageHeader title={MAIL_LABEL.disbursement} description="Approved applications eligible for this mail. Review the text, open it in your email client, then record it as sent." />
      <MailQueue kind="disbursement" canSend={can(user, "disbursement.send")} company={s.companyName} />
    </>
  );
}
