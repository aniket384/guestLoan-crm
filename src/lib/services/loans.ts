import "server-only";
import { loanLabel } from "@/lib/loan-label";
import { foreclosureQuote } from "@/lib/loan-rules";
import { audit, db, COL, nowIso, plain } from "./base";
import { pageOf, scanAll } from "./paging";
import { getSettings } from "./settings";
import { addMonths, decorate, withLateFee, type EmiView } from "./collections";
import { unpaidPrincipalMinor } from "@/lib/loan-calc";
import { getInquiryRaw } from "./inquiries";
import { todayStr } from "@/lib/dates";
import { ApiError, badRequest, notFound } from "@/lib/auth/guard";
import { flatSchedule } from "@/lib/loan-calc";
import type { SessionUser } from "@/lib/auth/session";
import type { CollectionDoc, EmiDoc, ExtensionDoc, InquiryDoc, LoanDoc } from "@/lib/types";
import type { z } from "zod";
import type { loanCreateSchema } from "@/lib/validators/loans";

export const OPEN_EXTENSION_STATUSES = ["DRAFT", "SUBMITTED", "UNDER_REVIEW", "APPROVED"] as const;

/** Loans may only be created from an approved, non-rejected inquiry. */
export function eligibility(inq: Pick<InquiryDoc, "status" | "rejected" | "archived">): { eligible: boolean; reason: string } {
  if (inq.archived) return { eligible: false, reason: "Inquiry is archived" };
  if (inq.rejected) return { eligible: false, reason: "Inquiry was rejected" };
  if (inq.status !== "Approved" && inq.status !== "Completed") return { eligible: false, reason: "Inquiry must be Approved or Completed" };
  return { eligible: true, reason: "" };
}

export async function loanAccess(actor: SessionUser, loan: Pick<LoanDoc, "inquiryId">) {
  // Agents only reach loans of inquiries assigned to them (same rule as the inquiry itself).
  return getInquiryRaw(actor, loan.inquiryId);
}

export async function getLoanRaw(actor: SessionUser, id: string): Promise<LoanDoc> {
  const s = await db().collection(COL.loans).doc(id).get();
  if (!s.exists) throw notFound("Loan not found");
  const loan = plain<LoanDoc>(s.data(), s.id);
  await loanAccess(actor, loan);
  return loan;
}

export async function createLoan(actor: SessionUser, input: z.infer<typeof loanCreateSchema>) {
  const inq = await getInquiryRaw(actor, input.inquiryId);
  const el = eligibility(inq);
  if (!el.eligible) throw badRequest(`Cannot create a loan: ${el.reason}`);
  const loanRef = db().collection(COL.loans).doc();
  const counterRef = db().collection(COL.systemSettings).doc("counters");
  const existingQ = db().collection(COL.loans).where("inquiryId", "==", inq.id);
  const { rows, totalInterestMinor } = flatSchedule(input.loanAmount, input.annualRatePct, input.tenureMonths);
  const now = nowIso();
  return db().runTransaction(async (tx) => {
    const existing = await tx.get(existingQ);
    if (existing.docs.some((d) => d.data().status === "ACTIVE")) throw new ApiError(409, "This inquiry already has an active loan");
    const cs = await tx.get(counterRef);
    const seq = (((cs.exists ? cs.data()!.loan : 0) as number | undefined) ?? 0) + 1;
    tx.set(counterRef, { loan: seq }, { merge: true });
    const loanNo = `LN-${String(seq).padStart(6, "0")}`;
    const loan: Omit<LoanDoc, "id"> = {
      loanNo, inquiryId: inq.id, customerId: inq.customerId, customerName: inq.customerName,
      assignedAgentId: inq.assignedAgentId, assignedAgentName: inq.assignedAgentName,
      loanAmountMinor: input.loanAmount, disbursedAmountMinor: input.disbursedAmount, disbursementDate: input.disbursementDate,
      processingFeeMinor: input.processingFee, annualRatePct: input.annualRatePct, tenureMonths: input.tenureMonths,
      emiAmountMinor: rows[0].amountMinor, firstEmiDate: input.firstEmiDate, scheduleVersion: 1, status: "ACTIVE", loanType: inq.caseStatus === "RELOAN" || !existing.empty ? "RELOAN" : "FRESH",
      createdBy: actor.uid, createdAt: now, updatedAt: now,
    };
    tx.set(loanRef, loan);
    for (const r of rows) {
      tx.set(db().collection(COL.emiRecords).doc(), {
        inquiryId: inq.id, customerId: inq.customerId, customerName: inq.customerName, customerPhone: inq.customerPhone,
        assignedAgentId: inq.assignedAgentId, assignedAgentName: inq.assignedAgentName,
        installmentNo: r.installmentNo, dueDate: addMonths(input.firstEmiDate, r.installmentNo - 1), amountMinor: r.amountMinor, paidMinor: 0, open: true,
        loanId: loanRef.id, loanNo, scheduleVersion: 1, principalMinor: r.principalMinor, interestMinor: r.interestMinor,
        createdAt: now, updatedAt: now,
      } satisfies Omit<EmiDoc, "id">);
    }
    await audit(actor, "loan.create", "loan", loanRef.id, `Created ${loanNo} for ${inq.customerName}`, { amountMinor: input.loanAmount, tenureMonths: input.tenureMonths, totalInterestMinor }, tx);
    return { id: loanRef.id, loanNo };
  });
}

/** Loans visible to the actor. Agents: loans of inquiries assigned to them. */
export async function scopedLoans(actor: SessionUser, filter: { inquiryId?: string }) {
  if (filter.inquiryId) {
    await getInquiryRaw(actor, filter.inquiryId); // 404 for agents that do not own it
    const s = await scanAll(db().collection(COL.loans).where("inquiryId", "==", filter.inquiryId));
    return { loans: s.docs.map((d) => plain<LoanDoc>(d.data(), d.id)), incomplete: s.incomplete };
  }
  if (actor.role === "ADMIN") {
    const s = await scanAll(db().collection(COL.loans));
    return { loans: s.docs.map((d) => plain<LoanDoc>(d.data(), d.id)), incomplete: s.incomplete };
  }
  const mine = await scanAll(db().collection(COL.inquiries).where("assignedAgentId", "==", actor.uid));
  const ids = mine.docs.map((d) => d.id);
  const loans: LoanDoc[] = [];
  for (let i = 0; i < ids.length; i += 30) {
    const snap = await db().collection(COL.loans).where("inquiryId", "in", ids.slice(i, i + 30)).get();
    loans.push(...snap.docs.map((d) => plain<LoanDoc>(d.data(), d.id)));
  }
  return { loans, incomplete: mine.incomplete };
}

function matchesStatus(l: LoanDoc, s: string) {
  if (s === "ACTIVE" || s === "CLOSED") return l.status === s;
  const label = loanLabel(l);
  return (s === "FRESH" && label === "Fresh") || (s === "RELOAN" && label === "Reloan") || (s === "EXTEND" && label === "Extend");
}

export async function listLoans(actor: SessionUser, f: { q?: string; status?: string; inquiryId?: string; limit: number; offset: number }) {
  const { loans, incomplete } = await scopedLoans(actor, { inquiryId: f.inquiryId });
  const term = f.q?.trim().toLowerCase();
  const all = loans
    .filter((l) => (!f.status || matchesStatus(l, f.status)) && (!term || l.loanNo.toLowerCase().includes(term) || l.customerName.toLowerCase().includes(term)))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const page = pageOf(all, f, incomplete);
  let eligible: { eligible: boolean; reason: string } | undefined;
  if (f.inquiryId) {
    const inq = await getInquiryRaw(actor, f.inquiryId);
    const hasActive = all.some((l) => l.status === "ACTIVE");
    eligible = hasActive ? { eligible: false, reason: "An active loan already exists" } : eligibility(inq);
  }
  return { ...page, eligibility: eligible };
}

export type PaymentLine = Pick<CollectionDoc, "id" | "amountMinor" | "collectedDate" | "transactionId" | "platform" | "paymentMode" | "enteredByName" | "remarks" | "createdAt"> & { verificationStatus: string };
export type ScheduleLine = EmiView & { lateFeeMinor?: number; payments: PaymentLine[] };

export type LoanSummary = {
  totalLoanAmountMinor: number; totalDisbursedMinor: number; totalEmiAmountMinor: number; totalVerifiedCollectedMinor: number;
  remainingOutstandingMinor: number; overdueAmountMinor: number; nextEmiDate: string | null; installments: number; paidInstallments: number;
};

/** Pure: summary numbers from the loan row set (all versions) and `today`. All inputs come from stored records. */
export function summarize(loan: Pick<LoanDoc, "loanAmountMinor" | "disbursedAmountMinor">, rows: EmiDoc[], today: string): LoanSummary {
  const active = rows.filter((r) => !r.superseded);
  const open = active.filter((r) => r.open);
  const upcoming = open.filter((r) => r.dueDate >= today).map((r) => r.dueDate).sort();
  return {
    totalLoanAmountMinor: loan.loanAmountMinor,
    totalDisbursedMinor: loan.disbursedAmountMinor,
    totalEmiAmountMinor: active.reduce((s, r) => s + r.amountMinor, 0),
    // Verified collections across every schedule version (superseded rows keep the money paid against them).
    totalVerifiedCollectedMinor: rows.reduce((s, r) => s + r.paidMinor, 0),
    remainingOutstandingMinor: open.reduce((s, r) => s + (r.amountMinor - r.paidMinor), 0),
    overdueAmountMinor: open.filter((r) => r.dueDate < today).reduce((s, r) => s + (r.amountMinor - r.paidMinor), 0),
    nextEmiDate: upcoming[0] ?? null,
    installments: active.length,
    paidInstallments: active.filter((r) => !r.open).length,
  };
}

export async function loanEmiRows(loanId: string): Promise<EmiDoc[]> {
  const s = await scanAll(db().collection(COL.emiRecords).where("loanId", "==", loanId));
  return s.docs.map((d) => plain<EmiDoc>(d.data(), d.id));
}

export async function getLoanDetail(actor: SessionUser, id: string) {
  const loan = await getLoanRaw(actor, id);
  const inq = await getInquiryRaw(actor, loan.inquiryId);
  const settings = await getSettings();
  const today = todayStr(settings.timezone);
  const rows = await loanEmiRows(id);
  const ids = new Set(rows.map((r) => r.id));
  const cs = await scanAll(db().collection(COL.collections).where("inquiryId", "==", loan.inquiryId));
  const byEmi = new Map<string, PaymentLine[]>();
  for (const d of cs.docs) {
    const c = plain<CollectionDoc>(d.data(), d.id);
    if (!ids.has(c.emiId)) continue;
    const line: PaymentLine = {
      id: c.id, amountMinor: c.amountMinor, collectedDate: c.collectedDate, transactionId: c.transactionId, platform: c.platform, paymentMode: c.paymentMode,
      enteredByName: c.enteredByName, remarks: c.remarks, createdAt: c.createdAt, verificationStatus: c.verificationStatus ?? "VERIFIED",
    };
    byEmi.set(c.emiId, [...(byEmi.get(c.emiId) ?? []), line]);
  }
  const lines: ScheduleLine[] = rows
    .map((r) => ({ ...withLateFee(decorate(r, today), settings.loanRules), payments: (byEmi.get(r.id) ?? []).sort((a, b) => a.createdAt.localeCompare(b.createdAt)) }))
    .sort((a, b) => (a.scheduleVersion ?? 1) - (b.scheduleVersion ?? 1) || a.installmentNo - b.installmentNo);
  const schedule = lines.filter((l) => !l.superseded).sort((a, b) => a.installmentNo - b.installmentNo || (a.scheduleVersion ?? 1) - (b.scheduleVersion ?? 1));
  const previousVersions = [...new Set(lines.filter((l) => l.superseded).map((l) => l.scheduleVersion ?? 1))].sort((a, b) => a - b)
    .map((v) => ({ version: v, rows: lines.filter((l) => l.superseded && (l.scheduleVersion ?? 1) === v) }));
  const extSnap = await db().collection(COL.loanExtensionRequests).where("loanId", "==", id).get();
  const histSnap = await db().collection(COL.loanExtensionHistory).where("loanId", "==", id).get();
  const extensions = extSnap.docs.map((d) => plain<ExtensionDoc>(d.data(), d.id)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const extensionHistory = histSnap.docs.map((d) => plain<Record<string, unknown> & { id: string; createdAt: string }>(d.data(), d.id)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return {
    loan: { ...loan, assignedAgentId: inq.assignedAgentId, assignedAgentName: inq.assignedAgentName },
    inquiry: { id: inq.id, inquiryNo: inq.inquiryNo, status: inq.status },
    summary: { ...summarize(loan, rows, today), lateFeesMinor: lines.reduce((s, l) => s + (l.lateFeeMinor ?? 0), 0) },
    foreclosure: loan.status === "ACTIVE" ? (() => {
      const unpaid = rows.filter((r) => !r.superseded && r.open);
      return foreclosureQuote(
        settings.loanRules,
        unpaid.reduce((s, r) => s + unpaidPrincipalMinor(r), 0),
        unpaid.reduce((s, r) => s + (r.amountMinor - r.paidMinor), 0),
        lines.reduce((s, l) => s + (l.lateFeeMinor ?? 0), 0),
      );
    })() : null,
    schedule,
    /** First three installments of the current schedule, as called out in the brief (derived, never hardcoded rows). */
    firstThree: schedule.slice(0, 3).map((s) => ({ installmentNo: s.installmentNo, dueDate: s.dueDate, amountMinor: s.amountMinor, status: s.displayStatus })),
    previousVersions,
    extensions,
    extensionHistory,
    today,
  };
}
