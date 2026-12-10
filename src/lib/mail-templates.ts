export type MailKind = "sanction" | "disbursement";

export const MAIL_LABEL: Record<MailKind, string> = { sanction: "Sanction Mail", disbursement: "Disbursement Mail" };

export function mailTemplate(kind: MailKind, v: { customerName: string; inquiryNo: string; company: string }) {
  if (kind === "sanction") {
    return {
      subject: `Loan sanction — ${v.inquiryNo}`,
      body: `Dear ${v.customerName},\n\nWe are pleased to inform you that your loan application ${v.inquiryNo} has been approved and sanctioned.\n\nOur team will contact you with the next steps. Please keep your documents ready.\n\nRegards,\n${v.company}`,
    };
  }
  return {
    subject: `Loan disbursement — ${v.inquiryNo}`,
    body: `Dear ${v.customerName},\n\nThis is to inform you that the disbursement for your loan application ${v.inquiryNo} has been processed.\n\nPlease contact us if you have any questions.\n\nRegards,\n${v.company}`,
  };
}
