import "server-only";
import { audit, db, COL, nowIso, plain } from "./base";
import { ApiError, badRequest } from "@/lib/auth/guard";
import type { SessionUser } from "@/lib/auth/session";
import type { InquiryDoc } from "@/lib/types";
import { getInquiryRaw } from "./inquiries";
import { getSettings } from "./settings";

export type RejectionHistoryRow = {
  id: string; inquiryId: string; inquiryNo: string; customerName: string; action: "REJECT" | "REOPEN"; reason: string; remarks: string;
  by: string; byName: string; at: string;
};

/** Reject an inquiry/application. Reason must come from the configurable list in Settings. */
export async function rejectInquiry(actor: SessionUser, inquiryId: string, input: { reason: string; remarks: string }) {
  const settings = await getSettings();
  if (!settings.rejectionReasons.includes(input.reason)) throw badRequest("Choose a rejection reason from the configured list");
  await getInquiryRaw(actor, inquiryId); // scope check
  const inqRef = db().collection(COL.inquiries).doc(inquiryId);
  const histRef = db().collection(COL.rejectionHistory).doc();
  const now = nowIso();
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(inqRef);
    const inq = snap.data() as InquiryDoc;
    if (inq.rejected) throw new ApiError(409, "This inquiry is already rejected");
    if (inq.status === "Approved" || inq.status === "Completed") throw new ApiError(409, `A ${inq.status} application cannot be rejected`);
    const rejection = { reason: input.reason, remarks: input.remarks, rejectedBy: actor.uid, rejectedByName: actor.name, rejectedAt: now };
    tx.update(inqRef, { rejected: true, rejection, updatedAt: now, updatedBy: actor.uid });
    tx.set(db().collection(COL.applications).doc(inquiryId), { rejected: true, rejectionReason: input.reason, updatedAt: now }, { merge: true });
    tx.set(histRef, { inquiryId, inquiryNo: inq.inquiryNo, customerName: inq.customerName, action: "REJECT", reason: input.reason, remarks: input.remarks, by: actor.uid, byName: actor.name, at: now });
    tx.set(inqRef.collection("history").doc(), { type: "rejected", text: `Rejected: ${input.reason}${input.remarks ? ` — ${input.remarks}` : ""}`, by: actor.uid, byName: actor.name, at: now });
    await audit(actor, "inquiry.reject", "inquiry", inquiryId, `Rejected ${inq.inquiryNo}: ${input.reason}`, { remarks: input.remarks }, tx);
  });
  return { ok: true, id: histRef.id };
}

/** Admin-only explicit reopen. The reason is mandatory and recorded in the rejection history. */
export async function reopenInquiry(actor: SessionUser, inquiryId: string, reason: string) {
  const inqRef = db().collection(COL.inquiries).doc(inquiryId);
  const histRef = db().collection(COL.rejectionHistory).doc();
  const now = nowIso();
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(inqRef);
    if (!snap.exists) throw new ApiError(404, "Inquiry not found");
    const inq = snap.data() as InquiryDoc;
    if (!inq.rejected) throw new ApiError(409, "This inquiry is not rejected");
    tx.update(inqRef, { rejected: false, rejection: null, updatedAt: now, updatedBy: actor.uid });
    tx.set(db().collection(COL.applications).doc(inquiryId), { rejected: false, rejectionReason: null, updatedAt: now }, { merge: true });
    tx.set(histRef, { inquiryId, inquiryNo: inq.inquiryNo, customerName: inq.customerName, action: "REOPEN", reason, remarks: `Previously rejected: ${inq.rejection?.reason ?? ""}`, by: actor.uid, byName: actor.name, at: now });
    tx.set(inqRef.collection("history").doc(), { type: "reopened", text: `Rejection reopened — ${reason}`, by: actor.uid, byName: actor.name, at: now });
    await audit(actor, "inquiry.reopen", "inquiry", inquiryId, `Reopened ${inq.inquiryNo}`, { reason }, tx);
  });
  return { ok: true, id: histRef.id };
}

export async function listRejectionHistory(actor: SessionUser, inquiryId: string) {
  await getInquiryRaw(actor, inquiryId);
  const snap = await db().collection(COL.rejectionHistory).where("inquiryId", "==", inquiryId).get();
  return { items: snap.docs.map((d) => plain<RejectionHistoryRow>(d.data(), d.id)).sort((a, b) => b.at.localeCompare(a.at)) };
}
