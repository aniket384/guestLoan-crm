export type MailKind = "disbursement";

export const MAIL_LABEL: Record<MailKind, string> = { disbursement: "Disbursement Mail" };

export function mailTemplate(_kind: MailKind, v: { customerName: string; inquiryNo: string; company: string }) {
  return {
    subject: `Loan disbursement — ${v.inquiryNo}`,
    body: `Dear ${v.customerName},\n\nThis is to inform you that the disbursement for your loan application ${v.inquiryNo} has been processed.\n\nPlease contact us if you have any questions.\n\nRegards,\n${v.company}`,
  };
}
