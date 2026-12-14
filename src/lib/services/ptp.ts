import "server-only";
import { audit, db, COL, nowIso, plain, FieldValue } from "./base";
import { ApiError, badRequest, notFound } from "@/lib/auth/guard";
import type { SessionUser } from "@/lib/auth/session";
import type { PtpDoc } from "@/lib/types";
import type { PtpStatus } from "@/lib/constants";
import { todayStr } from "@/lib/dates";
import { getSettings } from "./settings";
import { pageOf, scanAll } from "./paging";
import type { EmiDocExt } from "./collections";

export type PtpHistory = { at: string; by: string; byName: string; text: string };
export type PtpRecord = PtpDoc & { inquiryNo?: string | null; installmentNo?: number; history?: PtpHistory[] };
/** `status` as stored plus the effective status computed on read (a PENDING promise past its date reads as MISSED). */
export type PtpRow = PtpRecord & { effectiveStatus: PtpStatus; emiOutstandingMinor?: number };

export const effectiveStatus = (p: Pick<PtpDoc, "status" | "ptpDate">, today: string): PtpStatus =>
  p.status === "PENDING" && p.ptpDate < today ? "MISSED" : p.status;

function assertEmiAccess(actor: SessionUser, e: Pick<EmiDocExt, "assignedAgentId">) {
  if (actor.role !== "ADMIN" && e.assignedAgentId !== actor.uid) throw notFound("EMI not found");
}

/**
 * Records a Promise to Pay. A PTP never touches paidMinor/outstanding. Only one PENDING PTP exists per EMI:
 * a new one cancels the previous (history kept on both).
 */
export async function createPtp(actor: SessionUser, input: { emiId: string; ptpDate: string; amountMinor: number; remarks: string }) {
  const today = todayStr((await getSettings()).timezone);
  if (input.ptpDate < today) throw badRequest("Promise date cannot be in the past");
  const emiRef = db().collection(COL.emiRecords).doc(input.emiId);
  const ref = db().collection(COL.promisesToPay).doc();
  await db().runTransaction(async (tx) => {
    const es = await tx.get(emiRef);
    if (!es.exists) throw notFound("EMI not found");
    const e = es.data() as EmiDocExt & { loanNo?: string };
    assertEmiAccess(actor, e);
    if (e.superseded) throw new ApiError(409, "This installment was replaced by a loan extension");
    const outstanding = e.amountMinor - e.paidMinor;
    if (!e.open || outstanding <= 0) throw new ApiError(409, "EMI is already fully paid");
    if (input.amountMinor > outstanding) throw badRequest("Promised amount exceeds the outstanding balance");
    const prevRef = e.activePtp ? db().collection(COL.promisesToPay).doc(e.activePtp.id) : null;
    const prev = prevRef ? await tx.get(prevRef) : null;
    const inq = await tx.get(db().collection(COL.inquiries).doc(e.inquiryId));
    const now = nowIso();
    if (prevRef && prev?.exists && prev.data()!.status === "PENDING") {
      tx.update(prevRef, { status: "CANCELLED", resolvedAt: now, updatedAt: now, history: FieldValue.arrayUnion({ at: now, by: actor.uid, byName: actor.name, text: `Superseded by a new promise for ${input.ptpDate}` }) });
    }
    tx.set(ref, {
      inquiryId: e.inquiryId, inquiryNo: inq.exists ? inq.data()!.inquiryNo : null, loanId: e.loanId ?? null, loanNo: e.loanNo ?? null, emiId: input.emiId, installmentNo: e.installmentNo,
      customerId: e.customerId, customerName: e.customerName, assignedAgentId: e.assignedAgentId, ptpDate: input.ptpDate, promisedAmountMinor: input.amountMinor,
      status: "PENDING", followUpStatus: "New promise", remarks: input.remarks, recordedBy: actor.uid, recordedByName: actor.name,
      history: [{ at: now, by: actor.uid, byName: actor.name, text: `Promise recorded for ${input.ptpDate}` }], createdAt: now, updatedAt: now, resolvedAt: null,
    });
    tx.update(emiRef, { activePtp: { id: ref.id, date: input.ptpDate, amountMinor: input.amountMinor }, updatedAt: now });
    await audit(actor, "ptp.create", "ptp", ref.id, `PTP for ${e.customerName} EMI #${e.installmentNo} on ${input.ptpDate}`, { emiId: input.emiId, amountMinor: input.amountMinor }, tx);
  });
  return { id: ref.id };
}

export async function listPtps(actor: SessionUser, f: { status?: PtpStatus; inquiryId?: string; emiId?: string; agentId?: string }, page: { limit: number; offset: number }) {
  const today = todayStr((await getSettings()).timezone);
  let q: FirebaseFirestore.Query = db().collection(COL.promisesToPay);
  const scoped = actor.role === "ADMIN" ? f.agentId : actor.uid;
  if (scoped) q = q.where("assignedAgentId", "==", scoped);
  if (f.inquiryId) q = q.where("inquiryId", "==", f.inquiryId);
  if (f.emiId) q = q.where("emiId", "==", f.emiId);
  const { docs, incomplete } = await scanAll(q);
  let rows: PtpRow[] = docs.map((d) => { const p = plain<PtpRecord>(d.data(), d.id); return { ...p, effectiveStatus: effectiveStatus(p, today) }; });
  if (f.status) rows = rows.filter((r) => r.effectiveStatus === f.status);
  rows.sort((a, b) => (a.effectiveStatus === "PENDING" ? 0 : 1) - (b.effectiveStatus === "PENDING" ? 0 : 1) || a.ptpDate.localeCompare(b.ptpDate));
  return { ...pageOf(rows, page, incomplete), today };
}

/** Follow-up note / status text, or cancel. Never changes any payment amount. */
export async function updatePtp(actor: SessionUser, id: string, input: { action: "follow_up" | "cancel"; followUpStatus?: string; remarks: string }) {
  const ref = db().collection(COL.promisesToPay).doc(id);
  await db().runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists) throw notFound("Promise not found");
    const p = s.data() as PtpRecord;
    if (actor.role !== "ADMIN" && p.assignedAgentId !== actor.uid) throw notFound("Promise not found");
    const emiRef = db().collection(COL.emiRecords).doc(p.emiId);
    const es = input.action === "cancel" ? await tx.get(emiRef) : null;
    const now = nowIso();
    if (input.action === "cancel") {
      if (p.status !== "PENDING") throw new ApiError(409, "Only pending promises can be cancelled");
      if (es?.exists && (es.data() as EmiDocExt).activePtp?.id === id) tx.update(emiRef, { activePtp: null, updatedAt: now });
      tx.update(ref, { status: "CANCELLED", resolvedAt: now, updatedAt: now, history: FieldValue.arrayUnion({ at: now, by: actor.uid, byName: actor.name, text: `Cancelled${input.remarks ? `: ${input.remarks}` : ""}` }) });
      await audit(actor, "ptp.cancel", "ptp", id, `PTP cancelled for ${p.customerName}`, {}, tx);
      return;
    }
    if (p.status === "KEPT" || p.status === "CANCELLED") throw new ApiError(409, "This promise is already closed");
    if (!input.followUpStatus && !input.remarks) throw badRequest("Enter a follow-up status or remarks");
    tx.update(ref, {
      ...(input.followUpStatus ? { followUpStatus: input.followUpStatus } : {}), ...(input.remarks ? { remarks: input.remarks } : {}), updatedAt: now,
      history: FieldValue.arrayUnion({ at: now, by: actor.uid, byName: actor.name, text: `Follow-up${input.followUpStatus ? `: ${input.followUpStatus}` : ""}${input.remarks ? ` — ${input.remarks}` : ""}` }),
    });
    await audit(actor, "ptp.followup", "ptp", id, `PTP follow-up for ${p.customerName}`, { followUpStatus: input.followUpStatus ?? null }, tx);
  });
  return { ok: true };
}

/** Persists MISSED for promises whose date passed with the EMI still unpaid, clears the EMI's active PTP and notifies. Idempotent. */
export async function sweepMissedPtps(createNotification?: (id: string, data: Record<string, unknown>) => Promise<boolean>) {
  const today = todayStr((await getSettings()).timezone);
  const snap = await db().collection(COL.promisesToPay).where("status", "==", "PENDING").get();
  const admins = (await db().collection(COL.users).where("role", "==", "ADMIN").where("active", "==", true).get()).docs.map((d) => d.id);
  let marked = 0;
  for (const d of snap.docs) {
    const p = plain<PtpRecord>(d.data(), d.id);
    if (p.ptpDate >= today) continue;
    const did = await db().runTransaction(async (tx) => {
      const cur = await tx.get(d.ref);
      if (!cur.exists || cur.data()!.status !== "PENDING") return false;
      const emiRef = db().collection(COL.emiRecords).doc(p.emiId);
      const es = await tx.get(emiRef);
      const now = nowIso();
      tx.update(d.ref, { status: "MISSED", resolvedAt: now, updatedAt: now, followUpStatus: "Promise missed", history: FieldValue.arrayUnion({ at: now, by: "system", byName: "System", text: "Promise date passed without full payment: marked MISSED" }) });
      if (es.exists && (es.data() as EmiDocExt).activePtp?.id === d.id) tx.update(emiRef, { activePtp: null, updatedAt: now });
      return true;
    });
    if (!did) continue;
    marked++;
    if (createNotification) {
      const recips = new Set([...admins, ...(p.assignedAgentId ? [p.assignedAgentId] : [])]);
      for (const uid of recips) {
        await createNotification(`ptp_${d.id}_missed_${uid}`, {
          read: false, createdAt: nowIso(), kind: "ptp_missed", title: `Missed promise — ${p.customerName}`, body: `Promised payment for EMI #${p.installmentNo ?? ""} on ${p.ptpDate} was not received`,
          link: "/promises?status=MISSED", date: p.ptpDate, forUserId: uid,
        });
      }
    }
  }
  return { marked };
}
