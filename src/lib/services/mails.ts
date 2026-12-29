import { pageOf, scanAll } from "./paging";
import "server-only";
import { audit, db, COL, nowIso, plain } from "./base";
import { ApiError } from "@/lib/auth/guard";
import type { SessionUser } from "@/lib/auth/session";
import type { InquiryDoc } from "@/lib/types";
import type { InquiryStatus } from "@/lib/constants";
import { addHistory, getInquiryRaw } from "./inquiries";
import type { MailKind } from "@/lib/mail-templates";
import { canDeliver, deliverMail, senderFor } from "./mail-send";
import { getSettings } from "./settings";

export type MailInfo = { sentAt: string; subject: string; body: string; remarks: string; byName: string; count: number };
export type MailRow = {
  id: string; inquiryNo: string; customerName: string; customerEmail: string; status: InquiryStatus;
  agent: string | null; updatedAt: string; mail: MailInfo | null;
};

const field = (k: MailKind) => `${k}Mail`;

/** Approved and Completed applications are eligible for sanction and disbursement mails. */
export async function listMailQueue(actor: SessionUser, kind: MailKind, page: { limit: number; offset: number } = { limit: 100, offset: 0 }) {
  let q: FirebaseFirestore.Query = db().collection(COL.applications).where("status", "in", ["Approved", "Completed"]);
  if (actor.role !== "ADMIN") q = q.where("assignedAgentId", "==", actor.uid);
  const { docs, incomplete } = await scanAll(q);
  const apps = docs.map((d) => plain<Record<string, unknown> & { id: string }>(d.data(), d.id));
  const inqSnaps = apps.length ? await db().getAll(...apps.map((a) => db().collection(COL.inquiries).doc(a.id))) : [];
  const inq = new Map(inqSnaps.filter((s) => s.exists).map((s) => [s.id, s.data() as InquiryDoc]));
  const rows: MailRow[] = apps
    .filter((a) => inq.has(a.id) && !inq.get(a.id)!.archived)
    .map((a) => ({
      id: a.id, inquiryNo: a.inquiryNo as string, customerName: a.customerName as string, customerEmail: inq.get(a.id)!.customerEmail,
      status: a.status as InquiryStatus, agent: (a.assignedAgentName as string) ?? null, updatedAt: a.updatedAt as string,
      mail: (a[field(kind)] as MailInfo | undefined) ?? null,
    }))
    .sort((x, y) => y.updatedAt.localeCompare(x.updatedAt));
  return { ...pageOf(rows, page, incomplete), sender: { from: senderFor(kind), canDeliver: canDeliver() && !!senderFor(kind) } };
}

export async function recordMail(actor: SessionUser, kind: MailKind, inquiryId: string, v: { subject: string; body: string; remarks: string }) {
  const inq = await getInquiryRaw(actor, inquiryId);
  if (inq.status !== "Approved" && inq.status !== "Completed") throw new ApiError(409, "Mail is available only for Approved or Completed applications");
  const from = senderFor(kind);
  let delivered = false;
  if (from && canDeliver()) {
    const company = (await getSettings()).companyName;
    try { await deliverMail({ from, fromName: company, to: inq.customerEmail, subject: v.subject, text: v.body }); delivered = true; }
    catch (e) {
      console.error("mail delivery failed", e instanceof Error ? e.message : "unknown");
      throw new ApiError(502, "The email could not be sent. Check the SMTP settings for the sender mailbox and try again.");
    }
  }
  const ref = db().collection(COL.applications).doc(inquiryId);
  const now = nowIso();
  await db().runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const prev = (s.data()?.[field(kind)] as MailInfo | undefined)?.count ?? 0;
    const info: MailInfo = { sentAt: now, subject: v.subject, body: v.body, remarks: v.remarks, byName: actor.name, count: prev + 1 };
    tx.set(ref, { [field(kind)]: info, updatedAt: now }, { merge: true });
    tx.set(ref.collection("mails").doc(), { kind, from: from ?? null, delivery: delivered ? "smtp" : "manual", to: inq.customerEmail, ...v, by: actor.uid, byName: actor.name, at: now });
    await audit(actor, `${kind}Mail.record`, "application", inquiryId, `${kind === "sanction" ? "Sanction" : "Disbursement"} mail ${delivered ? "sent" : "recorded"} for ${inq.inquiryNo}`, { to: inq.customerEmail, from: from ?? null, delivered, subject: v.subject }, tx);
  });
  await addHistory(inquiryId, actor, "mail", `${kind === "sanction" ? "Sanction" : "Disbursement"} mail sent ${delivered ? `from ${from} ` : ""}to ${inq.customerEmail} — ${v.subject}`);
  return { ok: true, delivered, from };
}
