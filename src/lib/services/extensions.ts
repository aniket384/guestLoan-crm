import "server-only";
import { audit, db, COL, nowIso, plain } from "./base";
import { scanAll } from "./paging";
import { getSettings } from "./settings";
import { addMonths } from "./collections";
import { feeMinor } from "@/lib/loan-rules";
import { getLoanRaw, loanEmiRows, OPEN_EXTENSION_STATUSES, scopedLoans } from "./loans";
import { todayStr } from "@/lib/dates";
import { ApiError, badRequest, forbidden, notFound } from "@/lib/auth/guard";
import { extensionReference, revisedSchedule, unpaidPrincipalMinor } from "@/lib/loan-calc";
import { MAX_TENURE_MONTHS } from "@/lib/validators/loans";
import type { SessionUser } from "@/lib/auth/session";
import type { EmiDoc, ExtensionDoc, LoanDoc } from "@/lib/types";
import type { ExtensionStatus } from "@/lib/constants";

/** Run-time context of a loan's current schedule: what is still owed and over how many installments. */
export function extensionContext(rows: EmiDoc[]) {
  const unpaid = rows.filter((r) => !r.superseded && r.open).sort((a, b) => a.installmentNo - b.installmentNo);
  const outstandingMinor = unpaid.reduce((s, r) => s + (r.amountMinor - r.paidMinor), 0);
  const outstandingPrincipalMinor = unpaid.reduce((s, r) => s + unpaidPrincipalMinor(r), 0);
  return { unpaid, remaining: unpaid.length, outstandingMinor, outstandingPrincipalMinor };
}

type Ext = ExtensionDoc & { reference?: { referenceEmiMinor: number; referenceTotalMinor: number; referenceInterestMinor: number; differsFromReference: boolean } | null; cancelReason?: string | null };

const isAdmin = (u: SessionUser) => u.role === "ADMIN";

async function getExt(actor: SessionUser, id: string): Promise<{ ext: Ext; loan: LoanDoc }> {
  const s = await db().collection(COL.loanExtensionRequests).doc(id).get();
  if (!s.exists) throw notFound("Extension request not found");
  const ext = plain<Ext>(s.data(), s.id);
  const loan = await getLoanRaw(actor, ext.loanId); // enforces agent scope
  return { ext, loan };
}

export async function createExtension(actor: SessionUser, loanId: string, input: { requestedExtraMonths: number; proposedEmi: number; reason: string }) {
  const loan = await getLoanRaw(actor, loanId);
  if (loan.status !== "ACTIVE") throw badRequest("Only an active loan can be extended");
  const rows = await loanEmiRows(loanId);
  const ctx = extensionContext(rows);
  if (!ctx.remaining) throw badRequest("The loan has no outstanding installments to extend");
  if (ctx.remaining + input.requestedExtraMonths > MAX_TENURE_MONTHS) throw badRequest(`Revised remaining tenure cannot exceed ${MAX_TENURE_MONTHS} installments`);
  const v1Last = rows.filter((r) => (r.scheduleVersion ?? 1) === 1).map((r) => r.dueDate).sort().pop() ?? loan.firstEmiDate;
  const ref = db().collection(COL.loanExtensionRequests).doc();
  const openQ = db().collection(COL.loanExtensionRequests).where("loanId", "==", loanId);
  const now = nowIso();
  await db().runTransaction(async (tx) => {
    const existing = await tx.get(openQ);
    if (existing.docs.some((d) => (OPEN_EXTENSION_STATUSES as readonly string[]).includes(d.data().status))) throw new ApiError(409, "This loan already has an open extension request");
    const doc: Omit<ExtensionDoc, "id"> = {
      loanId, loanNo: loan.loanNo, inquiryId: loan.inquiryId, customerId: loan.customerId, customerName: loan.customerName, status: "DRAFT",
      originalLoanAmountMinor: loan.loanAmountMinor, originalStartDate: loan.disbursementDate, originalEndDate: v1Last,
      outstandingMinor: ctx.outstandingMinor, existingEmiMinor: loan.emiAmountMinor, existingTenureMonths: loan.tenureMonths,
      requestedExtraMonths: input.requestedExtraMonths, proposedEmiMinor: input.proposedEmi, reason: input.reason,
      requestedBy: actor.uid, requestedByName: actor.name, requestedAt: now, fromScheduleVersion: loan.scheduleVersion, createdAt: now, updatedAt: now,
    };
    tx.set(ref, doc);
    await audit(actor, "extension.create", "loanExtension", ref.id, `Extension request drafted for ${loan.loanNo}`, { loanId }, tx);
  });
  return { id: ref.id };
}

/** Detail with live figures and a REFERENCE flat-rate calculation (never used to decide anything). */
export async function getExtensionDetail(actor: SessionUser, id: string) {
  const { ext, loan } = await getExt(actor, id);
  const live = ext.status === "IMPLEMENTED" ? null : extensionContext(await loanEmiRows(loan.id));
  const extra = ext.approvedExtraMonths ?? ext.requestedExtraMonths;
  const reference = live && live.remaining ? extensionReference(live.outstandingPrincipalMinor, loan.annualRatePct, live.remaining + extra) : null;
  const effectiveEmi = ext.approvedEmiMinor ?? ext.proposedEmiMinor;
  return {
    extension: ext, loan: { id: loan.id, loanNo: loan.loanNo, annualRatePct: loan.annualRatePct, scheduleVersion: loan.scheduleVersion },
    live: live && { remaining: live.remaining, outstandingMinor: live.outstandingMinor, outstandingPrincipalMinor: live.outstandingPrincipalMinor },
    reference: reference && { ...reference, differsFromReference: effectiveEmi !== reference.referenceEmiMinor },
  };
}

export async function listLoanExtensions(actor: SessionUser, loanId: string) {
  await getLoanRaw(actor, loanId);
  const s = await db().collection(COL.loanExtensionRequests).where("loanId", "==", loanId).get();
  return { items: s.docs.map((d) => plain<Ext>(d.data(), d.id)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)) };
}

/** Requests across loans (approver worklist). Agents only see requests on loans of their own inquiries. */
export async function listExtensions(actor: SessionUser, statuses: ExtensionStatus[]) {
  const all: Ext[] = [];
  for (const st of statuses) {
    const s = await scanAll(db().collection(COL.loanExtensionRequests).where("status", "==", st));
    all.push(...s.docs.map((d) => plain<Ext>(d.data(), d.id)));
  }
  let items = all;
  if (!isAdmin(actor)) {
    const mine = new Set((await scopedLoans(actor, {})).loans.map((l) => l.id));
    items = all.filter((e) => mine.has(e.loanId));
  }
  return { items: items.sort((a, b) => b.createdAt.localeCompare(a.createdAt)) };
}

function requesterOrAdmin(actor: SessionUser, ext: ExtensionDoc) {
  if (!isAdmin(actor) && ext.requestedBy !== actor.uid) throw forbidden("Only the requester or an administrator can do this");
}

export async function updateDraft(actor: SessionUser, id: string, patch: { requestedExtraMonths?: number; proposedEmi?: number; reason?: string }) {
  const { ext } = await getExt(actor, id);
  requesterOrAdmin(actor, ext);
  if (ext.status !== "DRAFT") throw new ApiError(409, "Only a draft can be edited");
  const upd: Record<string, unknown> = { updatedAt: nowIso() };
  if (patch.requestedExtraMonths !== undefined) upd.requestedExtraMonths = patch.requestedExtraMonths;
  if (patch.proposedEmi !== undefined) upd.proposedEmiMinor = patch.proposedEmi;
  if (patch.reason !== undefined) upd.reason = patch.reason;
  const ref = db().collection(COL.loanExtensionRequests).doc(id);
  await db().runTransaction(async (tx) => {
    const cur = await tx.get(ref);
    if (cur.data()?.status !== "DRAFT") throw new ApiError(409, "Only a draft can be edited");
    tx.update(ref, upd);
    await audit(actor, "extension.update", "loanExtension", id, `Edited extension draft for ${ext.loanNo}`, {}, tx);
  });
  return { ok: true };
}

/** Guarded status change. `from` are the allowed current statuses; the check runs inside the transaction. */
async function move(actor: SessionUser, id: string, from: ExtensionStatus[], to: ExtensionStatus, patch: Record<string, unknown>, action: string, summary: (e: Ext) => string) {
  const ref = db().collection(COL.loanExtensionRequests).doc(id);
  await db().runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists) throw notFound("Extension request not found");
    const e = plain<Ext>(s.data(), s.id);
    if (!from.includes(e.status)) throw new ApiError(409, `Cannot move a ${e.status} request to ${to}`);
    tx.update(ref, { status: to, updatedAt: nowIso(), ...patch });
    await audit(actor, action, "loanExtension", id, summary(e), { from: e.status, to }, tx);
  });
  return { ok: true, status: to };
}

export async function submitExtension(actor: SessionUser, id: string) {
  const { ext } = await getExt(actor, id);
  requesterOrAdmin(actor, ext);
  return move(actor, id, ["DRAFT"], "SUBMITTED", { submittedAt: nowIso() }, "extension.submit", (e) => `Submitted extension request for ${e.loanNo}`);
}

export async function cancelExtension(actor: SessionUser, id: string, reason: string) {
  const { ext } = await getExt(actor, id);
  requesterOrAdmin(actor, ext);
  return move(actor, id, ["DRAFT", "SUBMITTED", "UNDER_REVIEW", "APPROVED"], "CANCELLED", { cancelReason: reason, cancelledAt: nowIso() }, "extension.cancel", (e) => `Cancelled extension request for ${e.loanNo}`);
}

export async function reviewExtension(actor: SessionUser, id: string) {
  await getExt(actor, id);
  return move(actor, id, ["SUBMITTED"], "UNDER_REVIEW", { reviewedBy: actor.uid, reviewedByName: actor.name, reviewedAt: nowIso() }, "extension.review", (e) => `Extension request for ${e.loanNo} taken under review`);
}

export async function rejectExtension(actor: SessionUser, id: string, reason: string) {
  await getExt(actor, id);
  return move(actor, id, ["SUBMITTED", "UNDER_REVIEW"], "REJECTED", { rejectionReason: reason, approvedBy: actor.uid, approvedByName: actor.name, approvedAt: nowIso() }, "extension.reject", (e) => `Rejected extension request for ${e.loanNo}`);
}

export async function approveExtension(actor: SessionUser, id: string, input: { approvedExtraMonths: number; approvedEmi: number; remarks: string }) {
  const { loan } = await getExt(actor, id);
  const ref = db().collection(COL.loanExtensionRequests).doc(id);
  const rowsQ = db().collection(COL.emiRecords).where("loanId", "==", loan.id);
  await db().runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const e = plain<Ext>(s.data(), s.id);
    if (e.status !== "UNDER_REVIEW") throw new ApiError(409, `Only a request under review can be approved (current: ${e.status})`);
    const ctx = extensionContext((await tx.get(rowsQ)).docs.map((d) => plain<EmiDoc>(d.data(), d.id)));
    if (!ctx.remaining) throw badRequest("The loan has no outstanding installments");
    const m = ctx.remaining + input.approvedExtraMonths;
    if (m > MAX_TENURE_MONTHS) throw badRequest(`Revised remaining tenure cannot exceed ${MAX_TENURE_MONTHS} installments`);
    if (input.approvedEmi * m < ctx.outstandingMinor) throw badRequest("Approved EMI × revised installments is lower than the outstanding amount; nothing may be written off");
    const ref0 = extensionReference(ctx.outstandingPrincipalMinor, loan.annualRatePct, m);
    const rules = (await getSettings()).loanRules;
    const extensionFeeMinor = feeMinor(rules.extensionFee.mode, rules.extensionFee.value, ctx.outstandingMinor);
    tx.update(ref, {
      extensionFeeMinor,
      status: "APPROVED", approvedExtraMonths: input.approvedExtraMonths, approvedEmiMinor: input.approvedEmi, approvedBy: actor.uid, approvedByName: actor.name,
      approvedAt: nowIso(), approvalRemarks: input.remarks, rejectionReason: null,
      reference: { ...ref0, differsFromReference: input.approvedEmi !== ref0.referenceEmiMinor }, updatedAt: nowIso(),
    });
    await audit(actor, "extension.approve", "loanExtension", id, `Approved extension for ${e.loanNo}: +${input.approvedExtraMonths} months, EMI ${input.approvedEmi / 100}`, { approvedEmiMinor: input.approvedEmi, approvedExtraMonths: input.approvedExtraMonths }, tx);
  });
  return { ok: true, status: "APPROVED" as const };
}

/**
 * Implements an APPROVED extension in one transaction. Original rows are never edited except to flag unpaid ones as superseded
 * (paidMinor and every collection record stay untouched); the old schedule is also snapshotted into the extension history.
 */
export async function implementExtension(actor: SessionUser, id: string) {
  const { loan } = await getExt(actor, id);
  const settings = await getSettings();
  const today = todayStr(settings.timezone);
  const ref = db().collection(COL.loanExtensionRequests).doc(id);
  const loanRef = db().collection(COL.loans).doc(loan.id);
  const rowsQ = db().collection(COL.emiRecords).where("loanId", "==", loan.id);
  const histRef = db().collection(COL.loanExtensionHistory).doc();
  return db().runTransaction(async (tx) => {
    const [es, ls, rs] = await Promise.all([tx.get(ref), tx.get(loanRef), tx.get(rowsQ)]);
    const e = plain<Ext>(es.data(), es.id);
    const l = plain<LoanDoc>(ls.data(), ls.id);
    if (e.status !== "APPROVED") throw new ApiError(409, `Only an approved request can be implemented (current: ${e.status})`);
    if (l.scheduleVersion !== e.fromScheduleVersion) throw new ApiError(409, "The loan schedule changed after this request was raised");
    const rows = rs.docs.map((d) => plain<EmiDoc>(d.data(), d.id));
    const ctx = extensionContext(rows);
    if (!ctx.remaining) throw badRequest("The loan has no outstanding installments");
    const extra = e.approvedExtraMonths!;
    const emi = e.approvedEmiMinor!;
    const m = ctx.remaining + extra;
    if (m > MAX_TENURE_MONTHS) throw badRequest(`Revised remaining tenure cannot exceed ${MAX_TENURE_MONTHS} installments`);
    if (emi * m < ctx.outstandingMinor) throw new ApiError(409, "Outstanding changed since approval; the approved terms no longer cover it. Re-submit for approval.");
    const now = nowIso();
    const newVersion = l.scheduleVersion + 1;
    const anchor = ctx.unpaid[0].dueDate; // new installments keep the original monthly cadence from the earliest unpaid due date
    const startNo = Math.max(0, ...rows.filter((r) => !r.superseded && !r.open).map((r) => r.installmentNo)) + 1;
    // 1) flag the unpaid installments (their paidMinor and collections stay exactly as they are)
    for (const r of ctx.unpaid) tx.update(db().collection(COL.emiRecords).doc(r.id), { superseded: true, open: false, supersededAt: now, updatedAt: now });
    // 2) revised installments under the approved terms
    revisedSchedule(ctx.outstandingPrincipalMinor, emi, m).forEach((r, i) => {
      tx.set(db().collection(COL.emiRecords).doc(), {
        inquiryId: l.inquiryId, customerId: l.customerId, customerName: l.customerName, customerPhone: ctx.unpaid[0].customerPhone,
        assignedAgentId: ctx.unpaid[0].assignedAgentId, assignedAgentName: ctx.unpaid[0].assignedAgentName,
        installmentNo: startNo + i, dueDate: addMonths(anchor, i), amountMinor: r.amountMinor, paidMinor: 0, open: true,
        loanId: l.id, loanNo: l.loanNo, scheduleVersion: newVersion, principalMinor: r.principalMinor, interestMinor: r.interestMinor,
        createdAt: now, updatedAt: now,
      } satisfies Omit<EmiDoc, "id">);
    });
    // 3) history + loan terms + request
    tx.set(histRef, {
      loanId: l.id, loanNo: l.loanNo, extensionId: id, inquiryId: l.inquiryId, customerId: l.customerId,
      previousTenureMonths: l.tenureMonths, revisedTenureMonths: l.tenureMonths + extra, previousEmiMinor: l.emiAmountMinor, revisedEmiMinor: emi,
      extensionDate: today, effectiveDate: today, reason: e.reason, approvalStatus: "IMPLEMENTED",
      approvedBy: e.approvedBy ?? null, approvedByName: e.approvedByName ?? null, approvedAt: e.approvedAt ?? null, implementedBy: actor.uid, implementedByName: actor.name,
      fromScheduleVersion: l.scheduleVersion, toScheduleVersion: newVersion, outstandingMinor: ctx.outstandingMinor, outstandingPrincipalMinor: ctx.outstandingPrincipalMinor,
      supersededRows: ctx.unpaid.map((r) => ({ id: r.id, installmentNo: r.installmentNo, dueDate: r.dueDate, amountMinor: r.amountMinor, paidMinor: r.paidMinor, principalMinor: r.principalMinor ?? null, interestMinor: r.interestMinor ?? null })),
      newInstallments: m, createdAt: now,
    });
    tx.update(loanRef, { scheduleVersion: newVersion, tenureMonths: l.tenureMonths + extra, emiAmountMinor: emi, updatedAt: now });
    tx.update(ref, { status: "IMPLEMENTED", implementedAt: now, implementedBy: actor.uid, effectiveDate: today, fromScheduleVersion: l.scheduleVersion, toScheduleVersion: newVersion, updatedAt: now });
    await audit(actor, "extension.implement", "loanExtension", id, `Implemented extension for ${l.loanNo}: schedule v${l.scheduleVersion} → v${newVersion}`, { installments: m, emiMinor: emi }, tx);
    return { ok: true, status: "IMPLEMENTED" as const, scheduleVersion: newVersion };
  });
}
