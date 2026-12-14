import { pageOf, scanAll } from "./paging";
import "server-only";
import { audit, db, COL, nowIso, plain } from "./base";
import { INQUIRY_STATUSES, type InquiryStatus } from "@/lib/constants";
import { can } from "@/lib/auth/permissions";
import { forbidden } from "@/lib/auth/guard";
import type { SessionUser } from "@/lib/auth/session";
import { assertNotRejected, getInquiryRaw } from "./inquiries";

export type ApplicationRow = {
  id: string; inquiryId: string; inquiryNo: string; customerName: string; status: InquiryStatus; assignedAgentId: string | null;
  assignedAgentName: string | null; remarks: string; updatedBy: string; updatedByName: string; updatedAt: string; createdDate: string;
  /** Mirrored from the inquiry when it is rejected / reopened (see rejections.ts). */
  rejected?: boolean; rejectionReason?: string | null;
};

export async function changeStatus(actor: SessionUser, inquiryId: string, to: InquiryStatus, remarks: string) {
  if (!can(actor, "application.edit")) throw forbidden("Missing permission: application.edit");
  if ((to === "Approved" || to === "Completed") && !can(actor, "application.approve")) throw forbidden("Missing permission: application.approve");
  const inq = await getInquiryRaw(actor, inquiryId);
  assertNotRejected(inq); // rejected records can never move to Approved/Completed (or anywhere) without an admin reopen
  const from = inq.status;
  if (from === to) return { ok: true, unchanged: true };
  if (from === "Completed" && actor.role !== "ADMIN") throw forbidden("Only Admin can reopen a completed application");
  const now = nowIso();
  await db().runTransaction(async (tx) => {
    const base = { status: to, updatedAt: now };
    tx.update(db().collection(COL.inquiries).doc(inquiryId), { ...base, updatedBy: actor.uid });
    tx.set(db().collection(COL.applications).doc(inquiryId), { ...base, remarks, updatedBy: actor.uid, updatedByName: actor.name }, { merge: true });
    tx.set(db().collection(COL.applications).doc(inquiryId).collection("history").doc(), { from, to, remarks, by: actor.uid, byName: actor.name, at: now });
    tx.set(db().collection(COL.inquiries).doc(inquiryId).collection("history").doc(), {
      type: "status", text: `Status changed: ${from} → ${to}${remarks ? ` — ${remarks}` : ""}`, by: actor.uid, byName: actor.name, at: now,
    });
    await audit(actor, "application.status", "application", inquiryId, `${inq.inquiryNo}: ${from} → ${to}`, { remarks }, tx);
  });
  return { ok: true };
}

export async function getApplication(actor: SessionUser, inquiryId: string) {
  await getInquiryRaw(actor, inquiryId);
  const s = await db().collection(COL.applications).doc(inquiryId).get();
  const h = await db().collection(COL.applications).doc(inquiryId).collection("history").orderBy("at", "desc").limit(100).get();
  return {
    application: s.exists ? plain<ApplicationRow>(s.data(), s.id) : null,
    history: h.docs.map((d) => plain<{ id: string; from: string | null; to: string; remarks: string; byName: string; at: string }>(d.data(), d.id)),
  };
}

export async function listApplications(actor: SessionUser, f: { q?: string; status?: string; agentId?: string; statuses?: string[]; limit?: number; offset?: number }) {
  let q: FirebaseFirestore.Query = db().collection(COL.applications);
  const scoped = actor.role === "ADMIN" ? f.agentId : actor.uid;
  if (scoped) q = q.where("assignedAgentId", "==", scoped);
  const onlyRejected = f.status === "Rejected"; // visible status backed by the rejected flag, filtered in memory
  if (f.status && !onlyRejected) q = q.where("status", "==", f.status);
  else if (!onlyRejected && f.statuses) q = q.where("status", "in", f.statuses);
  const { docs, incomplete } = await scanAll(q);
  let items = docs.map((d) => plain<ApplicationRow>(d.data(), d.id));
  if (onlyRejected) items = items.filter((i) => i.rejected);
  const term = f.q?.trim().toLowerCase();
  if (term) items = items.filter((i) => `${i.customerName} ${i.inquiryNo}`.toLowerCase().includes(term));
  items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return pageOf(items, { limit: f.limit ?? 100, offset: f.offset ?? 0 }, incomplete);
}

export { INQUIRY_STATUSES };
