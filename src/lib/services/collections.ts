import { pageOf, scanAll } from "./paging";
import "server-only";
import { createHash } from "crypto";
import { audit, cursorSnap, db, COL, nowIso, plain } from "./base";
import { addDays, diffDays, todayStr } from "@/lib/dates";
import { can } from "@/lib/auth/permissions";
import { ApiError, badRequest, notFound } from "@/lib/auth/guard";
import type { SessionUser } from "@/lib/auth/session";
import type { CollectionDoc, CustomerDoc, EmiDoc } from "@/lib/types";
import type { CollectionStatus, PaymentStatus } from "@/lib/constants";
import { getCustomer, getInquiryRaw, addHistory, panHash } from "./inquiries";
import { getSettings } from "./settings";
import { lateFeeMinor, type LoanRules } from "@/lib/loan-rules";
import { maskPan } from "@/lib/pan";

/** Denormalised helpers kept on the EMI document by the payment / PTP transactions (absent on legacy records). */
export type EmiDocExt = EmiDoc & {
  /** Sum of PENDING_VERIFICATION payments not yet applied to paidMinor. */
  pendingMinor?: number;
  /** The one open Promise-to-Pay for this EMI, if any. */
  activePtp?: { id: string; date: string; amountMinor: number } | null;
};

export type CollectionStatusView = CollectionStatus | "UPCOMING" | "DUE_TODAY" | "SUPERSEDED";

export type EmiView = EmiDocExt & {
  outstandingMinor: number;
  overdueDays: number;
  /** Unverified amount awaiting admin verification (never reduces outstanding). */
  pendingAmountMinor: number;
  /** What can still be submitted as a new payment (outstanding minus pending). */
  availableMinor: number;
  overdue: boolean;
  /** PTP recorded and still in the future/today: status NEW_PTP. A PTP never reduces outstanding. */
  ptpActive: boolean;
  /** The recorded PTP date has passed while the EMI is still unpaid. */
  ptpMissed: boolean;
  /** Derived from the EMI, verified payments and PTP. Never set by hand. */
  collectionStatus: CollectionStatusView;
  /** Inquiry number, shown as the loan account number until the EMI belongs to a loan (loanNo). */
  inquiryNo?: string;
  /** Legacy status names, kept for existing consumers. */
  displayStatus: "Paid" | "Partially Paid" | "Overdue" | "Due Today" | "Upcoming" | "Superseded";
};

/** Pure status derivation (unit-tested): PAID > NEW_PTP > PART_PAID > OVERDUE > DUE_TODAY > UPCOMING. */
export function deriveCollectionStatus(e: Pick<EmiDocExt, "open" | "superseded" | "paidMinor" | "dueDate" | "activePtp">, today: string): CollectionStatusView {
  if (e.superseded) return "SUPERSEDED";
  if (!e.open) return "PAID";
  if (e.activePtp && e.activePtp.date >= today) return "NEW_PTP";
  if (e.paidMinor > 0) return "PART_PAID";
  if (e.dueDate < today) return "OVERDUE";
  if (e.dueDate === today) return "DUE_TODAY";
  return "UPCOMING";
}

/** Adds the accrued (informational) late fee per the admin-configured rules. It never changes balance or status. */
export function withLateFee<T extends EmiView>(e: T, rules: LoanRules): T & { lateFeeMinor: number } {
  return { ...e, lateFeeMinor: e.superseded || !e.open ? 0 : lateFeeMinor(rules, e.outstandingMinor, e.overdueDays) };
}

export function decorate(e: EmiDocExt, today: string): EmiView {
  const outstandingMinor = e.amountMinor - e.paidMinor;
  const pendingAmountMinor = Math.max(0, e.pendingMinor ?? 0);
  const overdue = e.open && !e.superseded && e.dueDate < today;
  const overdueDays = overdue ? diffDays(today, e.dueDate) : 0;
  let displayStatus: EmiView["displayStatus"] = "Upcoming";
  if (e.superseded) displayStatus = "Superseded";
  else if (!e.open) displayStatus = "Paid";
  else if (e.dueDate < today) displayStatus = "Overdue";
  else if (e.dueDate === today) displayStatus = "Due Today";
  else if (e.paidMinor > 0) displayStatus = "Partially Paid";
  const ptpActive = !!e.activePtp && e.activePtp.date >= today && e.open && !e.superseded;
  const ptpMissed = !!e.activePtp && e.activePtp.date < today && e.open && !e.superseded;
  return {
    ...e, outstandingMinor, overdueDays, overdue, pendingAmountMinor, availableMinor: Math.max(0, outstandingMinor - pendingAmountMinor),
    ptpActive, ptpMissed, collectionStatus: deriveCollectionStatus(e, today), displayStatus,
  };
}

export function addMonths(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const total = m - 1 + n;
  const ny = y + Math.floor(total / 12);
  const nm = ((total % 12) + 12) % 12;
  const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  return `${ny}-${String(nm + 1).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}

async function emiAccess(actor: SessionUser, e: Pick<EmiDoc, "assignedAgentId">) {
  if (actor.role !== "ADMIN" && e.assignedAgentId !== actor.uid) throw notFound("EMI not found");
}

export async function createEmis(actor: SessionUser, input: { inquiryId: string; dueDate: string; amountMinor: number; count: number; installmentNo?: number }) {
  const inq = await getInquiryRaw(actor, input.inquiryId);
  if (inq.archived) throw badRequest("Inquiry is archived");
  const [loanSnap, emiSnap] = await Promise.all([
    db().collection(COL.loans).where("inquiryId", "==", inq.id).get(),
    db().collection(COL.emiRecords).where("inquiryId", "==", inq.id).get(),
  ]);
  if (loanSnap.docs.some((d) => d.data().status === "ACTIVE")) throw new ApiError(409, "This inquiry has an active loan. Its EMI schedule is managed from the loan page; use a loan extension to change it.");
  const used = new Set(emiSnap.docs.map((d) => d.data()).filter((e) => !e.superseded).map((e) => e.installmentNo as number));
  const start = input.installmentNo ?? (used.size ? Math.max(...used) + 1 : 1);
  for (let i = 0; i < input.count; i++) if (used.has(start + i)) throw new ApiError(409, `EMI #${start + i} already exists for this inquiry`);
  const now = nowIso();
  const b = db().batch();
  const ids: string[] = [];
  for (let i = 0; i < input.count; i++) {
    const ref = db().collection(COL.emiRecords).doc();
    ids.push(ref.id);
    b.set(ref, {
      inquiryId: inq.id, customerId: inq.customerId, customerName: inq.customerName, customerPhone: inq.customerPhone,
      assignedAgentId: inq.assignedAgentId, assignedAgentName: inq.assignedAgentName,
      installmentNo: start + i, dueDate: addMonths(input.dueDate, i), amountMinor: input.amountMinor, paidMinor: 0, open: true,
      createdBy: actor.uid, createdAt: now, updatedAt: now,
    });
  }
  await b.commit();
  await addHistory(inq.id, actor, "emi", `Added ${input.count} EMI record(s) from ${input.dueDate}`);
  await audit(actor, "emi.create", "emi", ids[0], `${input.count} EMI(s) for ${inq.inquiryNo}`, { amountMinor: input.amountMinor });
  return { ids };
}

/** Manual EMIs only: a loan's schedule is owned by the loan (use a loan extension to change it). */
export async function updateEmi(actor: SessionUser, id: string, patch: { dueDate?: string; amountMinor?: number; installmentNo?: number }) {
  const ref = db().collection(COL.emiRecords).doc(id);
  const first = await ref.get();
  if (!first.exists) throw notFound("EMI not found");
  const siblings = await db().collection(COL.emiRecords).where("inquiryId", "==", (first.data() as EmiDoc).inquiryId).get();
  await db().runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists) throw notFound("EMI not found");
    const e = s.data() as EmiDocExt;
    await emiAccess(actor, e);
    if (e.loanId) throw new ApiError(409, "This EMI belongs to a loan schedule. Use a loan extension to change it.");
    if (e.superseded) throw new ApiError(409, "This installment was replaced and cannot be edited");
    if (e.paidMinor > 0 || !e.open) throw new ApiError(409, "EMI with recorded payments cannot be edited");
    if ((e.pendingMinor ?? 0) > 0) throw new ApiError(409, "This EMI has payments awaiting verification. Verify or reject them first.");
    if (patch.installmentNo && patch.installmentNo !== e.installmentNo && siblings.docs.some((d) => d.id !== id && !d.data().superseded && d.data().installmentNo === patch.installmentNo)) {
      throw new ApiError(409, `EMI #${patch.installmentNo} already exists for this inquiry`);
    }
    tx.update(ref, {
      ...(patch.dueDate ? { dueDate: patch.dueDate } : {}), ...(patch.amountMinor ? { amountMinor: patch.amountMinor } : {}),
      ...(patch.installmentNo ? { installmentNo: patch.installmentNo } : {}), updatedAt: nowIso(),
    });
    await audit(actor, "emi.update", "emi", id, `EMI #${e.installmentNo} corrected for ${e.customerName}`, { before: { dueDate: e.dueDate, amountMinor: e.amountMinor, installmentNo: e.installmentNo }, after: patch }, tx);
  });
  await addHistory(first.data()!.inquiryId, actor, "emi", `Corrected EMI #${(first.data() as EmiDoc).installmentNo}`);
  return { ok: true };
}

export async function deleteEmi(actor: SessionUser, id: string) {
  const ref = db().collection(COL.emiRecords).doc(id);
  const s = await ref.get();
  if (!s.exists) throw notFound("EMI not found");
  const e = s.data() as EmiDoc;
  await emiAccess(actor, e);
  const pay = await db().collection(COL.collections).where("emiId", "==", id).limit(1).get();
  if (e.paidMinor > 0 || !pay.empty) throw new ApiError(409, "EMI with payment history cannot be deleted");
  if (e.loanId) throw new ApiError(409, "This EMI belongs to a loan schedule and cannot be deleted");
  await ref.delete();
  await audit(actor, "emi.delete", "emi", id, `EMI #${e.installmentNo} deleted for ${e.customerName}`);
  return { ok: true };
}

export type EmiFilters = { status?: string; agentId?: string; inquiryId?: string; from?: string; to?: string; cursor?: string | null; limit?: number };

export async function listEmis(actor: SessionUser, f: EmiFilters) {
  const settings = await getSettings();
  const today = todayStr(settings.timezone);
  const limit = Math.min(f.limit ?? 25, 100);
  let q: FirebaseFirestore.Query = db().collection(COL.emiRecords);
  const scoped = actor.role === "ADMIN" ? f.agentId : actor.uid;
  if (scoped) q = q.where("assignedAgentId", "==", scoped);
  let memFilter: ((e: EmiView) => boolean) | null = null;
  if (f.inquiryId) {
    q = q.where("inquiryId", "==", f.inquiryId);
    if (f.status) memFilter = statusFilter(f.status, today);
  } else {
    switch (f.status) {
      case "paid": q = q.where("open", "==", false); memFilter = statusFilter("paid", today); break; // superseded rows are also open=false
      case "overdue": q = q.where("open", "==", true).where("dueDate", "<", today); break;
      case "due_today": q = q.where("open", "==", true).where("dueDate", "==", today); break;
      case "upcoming": q = q.where("open", "==", true).where("dueDate", ">", today); break;
      case "open": q = q.where("open", "==", true); break;
      case "part_paid": case "new_ptp": q = q.where("open", "==", true); memFilter = statusFilter(f.status, today); break;
    }
  }
  if (f.from) q = q.where("dueDate", ">=", f.from);
  if (f.to) q = q.where("dueDate", "<=", f.to);
  q = q.orderBy("dueDate", f.status === "paid" ? "desc" : "asc");
  let query = q.limit(limit + 1);
  const cs = await cursorSnap(f.cursor, COL.emiRecords);
  if (cs) query = q.startAfter(cs).limit(limit + 1);
  const res = await query.get();
  const docs = res.docs.slice(0, limit);
  let items = docs.map((d) => withLateFee(decorate(plain<EmiDocExt>(d.data(), d.id), today), settings.loanRules));
  if (memFilter) items = items.filter(memFilter);
  const inqIds = [...new Set(items.map((i) => i.inquiryId))];
  if (inqIds.length) {
    const snaps = await db().getAll(...inqIds.map((id) => db().collection(COL.inquiries).doc(id)));
    const nos = new Map(snaps.filter((x) => x.exists).map((x) => [x.id, x.data()!.inquiryNo as string]));
    items = items.map((i) => ({ ...i, inquiryNo: nos.get(i.inquiryId) }));
  }
  return { items, nextCursor: res.docs.length > limit ? docs[docs.length - 1].ref.path : null, today };
}

function statusFilter(s: string, today: string): (e: EmiView) => boolean {
  return (e) => {
    if (s === "paid") return !e.open && !e.superseded;
    if (s === "overdue") return e.displayStatus === "Overdue";
    if (s === "due_today") return e.displayStatus === "Due Today";
    if (s === "upcoming") return e.open && e.dueDate > today;
    if (s === "open") return e.open && !e.superseded;
    if (s === "part_paid") return e.collectionStatus === "PART_PAID";
    if (s === "new_ptp") return e.collectionStatus === "NEW_PTP";
    return true;
  };
}

export const txnDocId = (platform: string, txn: string) => "txn_" + createHash("sha1").update(`${platform.toLowerCase()}|${txn.toLowerCase()}`).digest("hex");

/** Legacy payments (no verificationStatus) were applied instantly, so they count as VERIFIED everywhere. */
export const paymentStatusOf = (c: { verificationStatus?: PaymentStatus | null }): PaymentStatus => c.verificationStatus ?? "VERIFIED";
export const isCounted = (c: { verificationStatus?: PaymentStatus | null }) => paymentStatusOf(c) === "VERIFIED";

/**
 * Records a payment as PENDING_VERIFICATION. It does NOT change the EMI's paid amount; that happens only when an authorised
 * user verifies it (payments.ts). Duplicate guard: one immutable ledger key per platform+transaction ID. A key whose payment was
 * REJECTED may be re-submitted (the rejected collection stays in history; the ledger then points at the new submission).
 */
export async function recordCollection(
  actor: SessionUser,
  input: { emiId: string; amountMinor: number; collectedDate: string; transactionId: string; platform: string; paymentMode: string; remarks: string },
) {
  const settings = await getSettings();
  const today = todayStr(settings.timezone);
  if (input.collectedDate > today) throw badRequest("Collection date cannot be in the future");
  if (input.paymentMode.toLowerCase() !== "cash" && !input.transactionId) throw badRequest("Transaction ID is required for non-cash payments");
  const emiRef = db().collection(COL.emiRecords).doc(input.emiId);
  const colRef = db().collection(COL.collections).doc();
  const ledgerRef = db().collection(COL.paymentRecords).doc(input.transactionId ? txnDocId(input.platform, input.transactionId) : colRef.id);
  await db().runTransaction(async (tx) => {
    const es = await tx.get(emiRef);
    if (!es.exists) throw notFound("EMI not found");
    const e = es.data() as EmiDocExt;
    await emiAccess(actor, e);
    if (e.superseded) throw new ApiError(409, "This installment was replaced by a loan extension");
    const outstanding = e.amountMinor - e.paidMinor;
    if (!e.open || outstanding <= 0) throw new ApiError(409, "EMI is already fully paid");
    const pending = Math.max(0, e.pendingMinor ?? 0);
    if (input.amountMinor > outstanding) throw badRequest("Amount exceeds outstanding balance");
    if (input.amountMinor > outstanding - pending) throw badRequest(`Amount exceeds outstanding balance: ${pending / 100} is already awaiting verification`);
    const dup = await tx.get(ledgerRef);
    let previousIds: string[] = [];
    if (dup.exists) {
      const d = dup.data() as { verificationStatus?: PaymentStatus; collectionId?: string; previousCollectionIds?: string[] };
      if (d.verificationStatus !== "REJECTED") throw new ApiError(409, "This transaction ID has already been recorded for this platform");
      previousIds = [...(d.previousCollectionIds ?? []), ...(d.collectionId ? [d.collectionId] : [])];
    }
    const now = nowIso();
    tx.update(emiRef, { pendingMinor: pending + input.amountMinor, updatedAt: now });
    const col = {
      emiId: input.emiId, inquiryId: e.inquiryId, customerId: e.customerId, customerName: e.customerName, assignedAgentId: e.assignedAgentId,
      amountMinor: input.amountMinor, collectedDate: input.collectedDate, transactionId: input.transactionId, platform: input.platform,
      paymentMode: input.paymentMode, enteredBy: actor.uid, enteredByName: actor.name, remarks: input.remarks, status: "Pending verification", installmentNo: e.installmentNo,
      loanId: e.loanId ?? null, loanNo: e.loanNo ?? null, createdAt: now,
      verificationStatus: "PENDING_VERIFICATION" as PaymentStatus, proofPath: null, verifiedBy: null, verifiedByName: null, verifiedAt: null, rejectionReason: null,
      statusHistory: [{ status: "PENDING_VERIFICATION", at: now, by: actor.uid, byName: actor.name }],
    };
    tx.set(colRef, col);
    // Ledger entry guards duplicates. Its verificationStatus mirrors the payment through verify/reject/reverse (admin-only, audited).
    tx.set(ledgerRef, { ...col, collectionId: colRef.id, immutable: true, previousCollectionIds: previousIds });
    await audit(actor, "collection.record", "collection", colRef.id, `Recorded ${input.amountMinor / 100} (pending verification) for ${e.customerName} EMI #${e.installmentNo}`, { transactionId: input.transactionId, platform: input.platform }, tx);
  });
  return { id: colRef.id, verificationStatus: "PENDING_VERIFICATION" as PaymentStatus };
}

export async function listCollections(actor: SessionUser, f: { from: string; to: string; agentId?: string }) {
  let q: FirebaseFirestore.Query = db().collection(COL.collections);
  const scoped = actor.role === "ADMIN" ? f.agentId : actor.uid;
  if (scoped) q = q.where("assignedAgentId", "==", scoped);
  const { docs, incomplete } = await scanAll(q.where("collectedDate", ">=", f.from).where("collectedDate", "<=", f.to).orderBy("collectedDate", "desc"));
  const all = docs.map((d) => plain<CollectionDoc>(d.data(), d.id));
  return { cols: all.filter(isCounted), pendingCols: all.filter((c) => paymentStatusOf(c) === "PENDING_VERIFICATION"), incomplete };
}

export async function emiHistory(actor: SessionUser, emiId: string) {
  const es = await db().collection(COL.emiRecords).doc(emiId).get();
  if (!es.exists) throw notFound("EMI not found");
  await emiAccess(actor, es.data() as EmiDoc);
  const snap = await db().collection(COL.collections).where("emiId", "==", emiId).get();
  return snap.docs.map((d) => { const c = plain<CollectionDoc>(d.data(), d.id); return { ...c, verificationStatus: paymentStatusOf(c) }; }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Defaulters: customers with overdue open EMIs. PAN search needs the full PAN unless the user may view full PANs. */
export async function listDefaulters(actor: SessionUser, panQuery?: string, page: { limit: number; offset: number } = { limit: 100, offset: 0 }) {
  const settings = await getSettings();
  const today = todayStr(settings.timezone);
  let q: FirebaseFirestore.Query = db().collection(COL.emiRecords).where("open", "==", true).where("dueDate", "<", today);
  if (actor.role !== "ADMIN") q = q.where("assignedAgentId", "==", actor.uid);
  const { docs, incomplete } = await scanAll(q.orderBy("dueDate", "asc"));
  const emis = docs.map((d) => decorate(plain<EmiDocExt>(d.data(), d.id), today));
  const custIds = [...new Set(emis.map((e) => e.customerId))];
  const custSnaps = custIds.length ? await db().getAll(...custIds.map((id) => db().collection(COL.customers).doc(id))) : [];
  const custMap = new Map(custSnaps.filter((s) => s.exists).map((s) => [s.id, s.data() as CustomerDoc]));
  const fullPan = can(actor, "collections.view_full_pan");
  const pq = panQuery?.trim().toUpperCase();
  if (pq && !fullPan && pq.length !== 10) throw badRequest("Enter the complete 10-character PAN to search");
  const rows = custIds.map((cid) => {
    const c = custMap.get(cid);
    const list = emis.filter((e) => e.customerId === cid);
    const outstanding = list.reduce((s, e) => s + e.outstandingMinor, 0);
    const oldest = list[0];
    return {
      customerId: cid, customerName: c?.name ?? list[0].customerName, phone: c?.phone ?? list[0].customerPhone,
      panMasked: maskPan(c?.pan), pan: fullPan ? c?.pan ?? null : undefined, _pan: c?.pan ?? "",
      inquiryId: oldest.inquiryId, assignedAgentName: oldest.assignedAgentName, emiDueDate: oldest.dueDate, overdueDays: Math.max(...list.map((e) => e.overdueDays)),
      overdueEmis: list.length, outstandingMinor: outstanding,
      collectionStatus: list.some((e) => e.paidMinor > 0) ? "Partially Collected" : "Not Collected",
    };
  });
  const filtered = pq ? rows.filter((r) => (fullPan ? r._pan.includes(pq) : r._pan === pq)) : rows;
  const sorted = filtered.map(({ _pan, ...r }) => (void _pan, r)).sort((a, b) => b.overdueDays - a.overdueDays);
  return pageOf(sorted, page, incomplete);
}

export async function collectionSummary(actor: SessionUser, from: string, to: string, agentId?: string, page: { limit: number; offset: number } = { limit: 100, offset: 0 }) {
  const settings = await getSettings();
  const today = todayStr(settings.timezone);
  const { cols, pendingCols, incomplete } = await listCollections(actor, { from, to, agentId });
  const scoped = actor.role === "ADMIN" ? agentId : actor.uid;
  const base = () => {
    let q: FirebaseFirestore.Query = db().collection(COL.emiRecords).where("open", "==", true);
    if (scoped) q = q.where("assignedAgentId", "==", scoped);
    return q;
  };
  const [pending, overdue] = await Promise.all([base().where("dueDate", ">=", today).count().get(), base().where("dueDate", "<", today).count().get()]);
  const byAgent = new Map<string, { agent: string; count: number; amountMinor: number }>();
  for (const c of cols) {
    const key = c.enteredBy;
    const cur = byAgent.get(key) ?? { agent: c.enteredByName, count: 0, amountMinor: 0 };
    cur.count++; cur.amountMinor += c.amountMinor;
    byAgent.set(key, cur);
  }
  const byDay = new Map<string, number>();
  for (const c of cols) byDay.set(c.collectedDate, (byDay.get(c.collectedDate) ?? 0) + c.amountMinor);
  return {
    totalMinor: cols.reduce((s, c) => s + c.amountMinor, 0), count: cols.length,
    pending: pending.data().count, overdue: overdue.data().count,
    pendingVerificationCount: pendingCols.length, pendingVerificationMinor: pendingCols.reduce((a, c) => a + c.amountMinor, 0),
    byAgent: [...byAgent.values()].sort((a, b) => b.amountMinor - a.amountMinor),
    byDay: [...byDay.entries()].sort().map(([date, amountMinor]) => ({ date, amountMinor })),
    ...(() => { const { items, meta } = pageOf(cols, page, incomplete); return { transactions: items, meta }; })(),
  };
}

// ---------- Fee updates ----------
export async function listFeeUpdates(page: { limit: number; offset: number } = { limit: 100, offset: 0 }) {
  const { docs, incomplete } = await scanAll(db().collection(COL.feeUpdates).orderBy("dueDate", "asc"));
  return pageOf(docs.map((d) => plain<{ id: string; title: string; dueDate: string; remarks: string; status: "Scheduled" | "Updated"; updatedDate?: string; updatedByName?: string }>(d.data(), d.id)), page, incomplete);
}
export async function createFeeUpdate(actor: SessionUser, v: { title: string; dueDate: string; remarks: string }) {
  const ref = db().collection(COL.feeUpdates).doc();
  await ref.set({ ...v, status: "Scheduled", createdBy: actor.uid, createdAt: nowIso() });
  await audit(actor, "feeUpdate.create", "feeUpdate", ref.id, `Scheduled fee update: ${v.title}`);
  return { id: ref.id };
}
export async function completeFeeUpdate(actor: SessionUser, id: string, v: { updatedDate: string; remarks: string }) {
  const ref = db().collection(COL.feeUpdates).doc(id);
  if (!(await ref.get()).exists) throw notFound("Fee update not found");
  await ref.update({ status: "Updated", updatedDate: v.updatedDate, completionRemarks: v.remarks, updatedBy: actor.uid, updatedByName: actor.name, updatedAt: nowIso() });
  await audit(actor, "feeUpdate.complete", "feeUpdate", id, "Fee update marked as updated");
  return { ok: true };
}
export async function deleteFeeUpdate(actor: SessionUser, id: string) {
  const ref = db().collection(COL.feeUpdates).doc(id);
  const s = await ref.get();
  if (!s.exists) throw notFound("Fee update not found");
  if (s.data()!.status === "Updated") throw new ApiError(409, "Completed fee updates are kept for audit");
  await ref.delete();
  await audit(actor, "feeUpdate.delete", "feeUpdate", id, "Scheduled fee update removed");
  return { ok: true };
}
void addDays; void panHash; void getCustomer;
