import { requirePage } from "@/lib/page-guard";
import { can } from "@/lib/auth/permissions";
import { getSettings } from "@/lib/services/settings";
import { PageHeader } from "@/components/ui/states";
import { MailQueue } from "@/components/crm/mail-queue";
import { MAIL_LABEL } from "@/lib/mail-templates";

export const metadata = { title: MAIL_LABEL.sanction };

export default async function Page() {
  const user = await requirePage("sanction.view");
  const s = await getSettings();
  return (
    <>
      <PageHeader title={MAIL_LABEL.sanction} description="Approved applications eligible for this mail. Review the text, open it in your email client, then record it as sent." />
      <MailQueue kind="sanction" canSend={can(user, "sanction.send")} company={s.companyName} />
    </>
  );
}
