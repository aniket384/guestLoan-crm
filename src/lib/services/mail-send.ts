import "server-only";
import nodemailer from "nodemailer";
import type { MailKind } from "@/lib/mail-templates";

/** Sanction mails always go out from this address (client requirement). Override with SANCTION_MAIL_FROM only for testing. */
export const SANCTION_FROM = "sales@guestloan.com";

export function senderFor(kind: MailKind): string | null {
  if (kind === "sanction") return process.env.SANCTION_MAIL_FROM || SANCTION_FROM;
  return process.env.DISBURSEMENT_MAIL_FROM || null;
}

/** True when real delivery is configured (SMTP credentials, or the in-memory JSON transport used by tests). */
export function canDeliver(): boolean {
  return process.env.MAIL_TRANSPORT === "json" || !!(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

function transport() {
  if (process.env.MAIL_TRANSPORT === "json") return nodemailer.createTransport({ jsonTransport: true });
  const port = Number(process.env.SMTP_PORT || 465);
  return nodemailer.createTransport({ host: process.env.SMTP_HOST, port, secure: port === 465, auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } });
}

export async function deliverMail(m: { from: string; fromName: string; to: string; subject: string; text: string }) {
  const info = await transport().sendMail({ from: { name: m.fromName, address: m.from }, to: m.to, subject: m.subject, text: m.text, replyTo: m.from });
  return { messageId: String(info.messageId ?? "") };
}
