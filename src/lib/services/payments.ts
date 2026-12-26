import "server-only";
import { randomUUID } from "crypto";
import { audit, db, COL, nowIso, plain, FieldValue } from "./base";
import { bucket } from "@/lib/firebase/admin";
import { ApiError, badRequest, forbidden, notFound } from "@/lib/auth/guard";
import { can } from "@/lib/auth/permissions";
import type { SessionUser } from "@/lib/auth/session";
import type { CollectionDoc } from "@/lib/types";
import { ALLOWED_UPLOAD_TYPES, MAX_UPLOAD_BYTES, type PaymentStatus } from "@/lib/constants";
import { isCounted, paymentStatusOf, txnDocId, type EmiDocExt } from "./collections";
import { matchesMagic } from "./documents";
import { pageOf, scanAll } from "./paging";

type Transition = { status: PaymentStatus; at: string; by: string; byName: string; reason?: string };
export type PaymentRow = Omit<CollectionDoc, "verificationStatus"> & {
  verificationStatus: PaymentStatus;
  loanNo?: string | null;
  installmentNo?: number;
  hasProof: boolean;
  statusHistory: Transition[];
};

const present = (c: CollectionDoc & { statusHistory?: Transition[]; installmentNo?: number; loanNo?: string | null; proof?: { path?: string; name?: string; contentType?: string; size?: number; uploadedAt?: string }; proofHistory?: unknown }): PaymentRow => {
  // Storage paths never leave the server: expose only the proof's display metadata.
  const { proofPath, proof, proofHistory, ...rest } = c;
  void proofHistory;
  return {
    ...rest, verificationStatus: paymentStatusOf(c), hasProof: !!proofPath, statusHistory: c.statusHistory ?? [],
    ...(proof ? { proof: { name: proof.name, contentType: proof.contentType, size: proof.size, uploadedAt: proof.uploadedAt } } : {}),
  } as PaymentRow;
};

/** Agents only reach payments on EMIs assigned to them; admins reach everything. */
function assertScope(actor: SessionUser, c: Pick<CollectionDoc, "assignedAgentId">) {
  if (actor.role !== "ADMIN" && c.assignedAgentId !== actor.uid) throw notFound("Payment not found");
}

export async function listPayments(actor: SessionUser, f: { status?: PaymentStatus; emiId?: string; inquiryId?: string }, page: { limit: number; offset: number }) {
  let q: FirebaseFirestore.Query = db().collection(COL.collections);
  if (actor.role !== "ADMIN") q = q.where("assignedAgentId", "==", actor.uid);
  if (f.emiId) q = q.where("emiId", "==", f.emiId);
  else if (f.inquiryId) q = q.where("inquiryId", "==", f.inquiryId);
  // Legacy rows have no verificationStatus (they mean VERIFIED), so status is filtered in memory after an equality-only read.
  if (f.status && f.status !== "VERIFIED") q = q.where("verificationStatus", "==", f.status);
  const { docs, incomplete } = await scanAll(q);
  let rows = docs.map((d) => present(plain<CollectionDoc>(d.data(), d.id)));
  if (f.status) rows = rows.filter((r) => r.verificationStatus === f.status);
  rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return pageOf(rows, page, incomplete);
}

async function load(actor: SessionUser, id: string) {
  const ref = db().collection(COL.collections).doc(id);
  const s = await ref.get();
  if (!s.exists) throw notFound("Payment not found");
  assertScope(actor, s.data() as CollectionDoc);
  return ref;
}

const ledgerRefOf = (c: { transactionId?: string; platform?: string }, id: string) =>
  db().collection(COL.paymentRecords).doc(c.transactionId ? txnDocId(String(c.platform), c.transactionId) : id);

/**
 * Verify: the only way a payment starts to reduce the outstanding balance.
 * Maker-checker: a non-admin cannot verify an entry they made themselves.
 */
export async function verifyPayment(actor: SessionUser, id: string) {
  const ref = await load(actor, id);
  await db().runTransaction(async (tx) => {
    const cs = await tx.get(ref);
    const c = cs.data() as CollectionDoc & { statusHistory?: Transition[] };
    if (paymentStatusOf(c) !== "PENDING_VERIFICATION") throw new ApiError(409, "Only payments pending verification can be verified");
    if (actor.role !== "ADMIN" && c.enteredBy === actor.uid) throw forbidden("You cannot verify a payment you entered yourself");
    const emiRef = db().collection(COL.emiRecords).doc(c.emiId);
    const es = await tx.get(emiRef);
    if (!es.exists) throw notFound("EMI not found");
    const e = es.data() as EmiDocExt;
    if (e.superseded) throw new ApiError(409, "This installment was replaced by a loan extension");
    const outstanding = e.amountMinor - e.paidMinor;
    if (!e.open || c.amountMinor > outstanding) throw new ApiError(409, "Payment now exceeds the outstanding balance of this EMI; reject it instead");
    // Reads before writes: resolve the PTP that may become KEPT.
    const ptpRef = e.activePtp ? db().collection(COL.promisesToPay).doc(e.activePtp.id) : null;
    const ps = ptpRef ? await tx.get(ptpRef) : null;
    const ledger = ledgerRefOf(c, id);
    const now = nowIso();
    const paid = e.paidMinor + c.amountMinor;
    const closes = paid >= e.amountMinor;
    // Loan auto-close: if this payment settles the last open installment, the loan is closed (reads before writes).
    let closeLoanRef: FirebaseFirestore.DocumentReference | null = null;
    if (closes && e.loanId) {
      const rows = await tx.get(db().collection(COL.emiRecords).where("loanId", "==", e.loanId));
      const others = rows.docs.filter((d) => d.id !== es.id).map((d) => d.data());
      if (others.every((o) => o.superseded || !o.open)) closeLoanRef = db().collection(COL.loans).doc(e.loanId);
    }
    tx.update(emiRef, {
      paidMinor: paid, open: !closes, pendingMinor: Math.max(0, (e.pendingMinor ?? 0) - c.amountMinor), updatedAt: now,
      ...(closes && e.activePtp ? { activePtp: null } : {}),
    });
    if (closes && ptpRef && ps?.exists && ps.data()!.status === "PENDING") {
      tx.update(ptpRef, { status: "KEPT", resolvedAt: now, updatedAt: now, history: FieldValue.arrayUnion({ at: now, by: actor.uid, byName: actor.name, text: "Marked KEPT: EMI fully paid by verified payments" }) });
    }
    tx.update(ref, {
      verificationStatus: "VERIFIED", status: "Completed", verifiedBy: actor.uid, verifiedByName: actor.name, verifiedAt: now,
      statusHistory: FieldValue.arrayUnion({ status: "VERIFIED", at: now, by: actor.uid, byName: actor.name }),
    });
    tx.set(ledger, { verificationStatus: "VERIFIED", verifiedAt: now }, { merge: true });
    if (closeLoanRef) {
      tx.update(closeLoanRef, { status: "CLOSED", closedAt: now, updatedAt: now });
      await audit(actor, "loan.close", "loan", closeLoanRef.id, `Loan ${e.loanNo ?? closeLoanRef.id} closed: all installments paid`, { emiId: c.emiId }, tx);
    }
    await audit(actor, "payment.verify", "collection", id, `Verified ${c.amountMinor / 100} for ${c.customerName} EMI #${e.installmentNo}${closes ? " (EMI fully paid)" : ""}`, { emiId: c.emiId }, tx);
  });
  return { ok: true };
}

export async function rejectPayment(actor: SessionUser, id: string, reason: string) {
  const ref = await load(actor, id);
  await db().runTransaction(async (tx) => {
    const cs = await tx.get(ref);
    const c = cs.data() as CollectionDoc;
    if (paymentStatusOf(c) !== "PENDING_VERIFICATION") throw new ApiError(409, "Only payments pending verification can be rejected");
    if (actor.role !== "ADMIN" && c.enteredBy === actor.uid) throw forbidden("You cannot reject a payment you entered yourself");
    const emiRef = db().collection(COL.emiRecords).doc(c.emiId);
    const es = await tx.get(emiRef);
    const now = nowIso();
    if (es.exists) tx.update(emiRef, { pendingMinor: Math.max(0, ((es.data() as EmiDocExt).pendingMinor ?? 0) - c.amountMinor), updatedAt: now });
    tx.update(ref, {
      verificationStatus: "REJECTED", status: "Rejected", rejectionReason: reason, verifiedBy: actor.uid, verifiedByName: actor.name, verifiedAt: now,
      statusHistory: FieldValue.arrayUnion({ status: "REJECTED", at: now, by: actor.uid, byName: actor.name, reason }),
    });
    tx.set(ledgerRefOf(c, id), { verificationStatus: "REJECTED", rejectedAt: now }, { merge: true });
    await audit(actor, "payment.reject", "collection", id, `Rejected ${c.amountMinor / 100} for ${c.customerName}: ${reason}`, { emiId: c.emiId }, tx);
  });
  return { ok: true };
}

/** Reversal never deletes the payment: it stays in history as REVERSED and its transaction ID stays blocked. */
export async function reversePayment(actor: SessionUser, id: string, reason: string) {
  const ref = await load(actor, id);
  await db().runTransaction(async (tx) => {
    const cs = await tx.get(ref);
    const c = cs.data() as CollectionDoc;
    if (paymentStatusOf(c) !== "VERIFIED") throw new ApiError(409, "Only verified payments can be reversed");
    const emiRef = db().collection(COL.emiRecords).doc(c.emiId);
    const es = await tx.get(emiRef);
    if (!es.exists) throw notFound("EMI not found");
    const e = es.data() as EmiDocExt;
    if (e.superseded) throw new ApiError(409, "This installment was replaced by a loan extension and cannot be changed");
    const loanRef = e.loanId ? db().collection(COL.loans).doc(e.loanId) : null;
    const ls = loanRef ? await tx.get(loanRef) : null;
    const now = nowIso();
    const paid = Math.max(0, e.paidMinor - c.amountMinor);
    tx.update(emiRef, { paidMinor: paid, open: true, updatedAt: now });
    if (loanRef && ls?.exists && ls.data()!.status === "CLOSED") {
      tx.update(loanRef, { status: "ACTIVE", closedAt: null, updatedAt: now });
      await audit(actor, "loan.reopen", "loan", loanRef.id, `Loan ${e.loanNo ?? loanRef.id} reopened: payment reversed`, { emiId: c.emiId }, tx);
    }
    tx.update(ref, {
      verificationStatus: "REVERSED", status: "Reversed", reversedBy: actor.uid, reversedAt: now, reversalReason: reason,
      statusHistory: FieldValue.arrayUnion({ status: "REVERSED", at: now, by: actor.uid, byName: actor.name, reason }),
    });
    tx.set(ledgerRefOf(c, id), { verificationStatus: "REVERSED", reversedAt: now }, { merge: true });
    await audit(actor, "payment.reverse", "collection", id, `Reversed ${c.amountMinor / 100} for ${c.customerName} EMI #${e.installmentNo}: ${reason}`, { emiId: c.emiId }, tx);
  });
  return { ok: true };
}

// ---------- Payment proof (private storage, authorised streaming only) ----------
export async function uploadProof(actor: SessionUser, id: string, file: File) {
  if (!ALLOWED_UPLOAD_TYPES.includes(file.type)) throw badRequest("Only PDF, JPG, PNG or WEBP files are allowed");
  if (file.size > MAX_UPLOAD_BYTES) throw badRequest("File exceeds 10 MB");
  if (file.size === 0) throw badRequest("File is empty");
  const ref = await load(actor, id);
  const snap = await ref.get();
  const c = snap.data() as CollectionDoc;
  const status = paymentStatusOf(c);
  if (status === "REJECTED" || status === "REVERSED") throw new ApiError(409, "Proof cannot be added to a rejected or reversed payment");
  if (actor.role !== "ADMIN" && c.enteredBy !== actor.uid) throw forbidden("Only the person who recorded the payment can attach proof");
  const buf = Buffer.from(await file.arrayBuffer());
  if (!matchesMagic(file.type, buf)) throw badRequest("File content does not match its type");
  const safe = file.name.replace(/[^\w.\-]+/g, "_").slice(-80) || "file";
  const path = `payment-proofs/${id}/${randomUUID()}-${safe}`;
  await bucket().file(path).save(buf, { contentType: file.type, resumable: false, metadata: { cacheControl: "private, max-age=0" } });
  const now = nowIso();
  const meta = { path, name: file.name, size: file.size, contentType: file.type, uploadedAt: now, uploadedBy: actor.uid };
  // Earlier proofs are never overwritten: the previous one moves to proofHistory.
  await ref.update({ proofPath: path, proof: meta, proofHistory: FieldValue.arrayUnion(meta) });
  await audit(actor, "payment.proof.upload", "collection", id, `Proof attached (${file.name})`);
  return { ok: true };
}

export async function authorizeProof(actor: SessionUser, id: string) {
  const ref = await load(actor, id);
  const c = (await ref.get()).data() as CollectionDoc & { proof?: { path: string; name: string; contentType: string } };
  if (!c.proofPath || !c.proof) throw notFound("No proof attached");
  const [buf] = await bucket().file(c.proofPath).download();
  await audit(actor, "document.access", "collection", id, `Accessed payment proof ${c.proof.name}`);
  return { file: c.proof, buf };
}

export const canViewPayments = (u: SessionUser) => can(u, "payments.view");
export { isCounted };
