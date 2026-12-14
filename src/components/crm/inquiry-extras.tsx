"use client";
import { CaseCard } from "./sections/case-card";
import { RejectionCard } from "./sections/rejection-card";
import { BankCard } from "./sections/bank-card";
import { LoanCard } from "./sections/loan-card";
import { PtpCard } from "./sections/ptp-card";
import { CallHistoryCard } from "./sections/call-history-card";
import { VisitHistoryCard } from "./sections/visit-history-card";
import type { XPerms } from "./sections/types";

/** Mount point for the cards owned by the case, loan, PTP, call and field-visit modules. */
export function InquiryExtras({ inquiryId, xperms, archived }: { inquiryId: string; xperms: XPerms; archived?: boolean }) {
  const p = { inquiryId, xperms, archived };
  return (
    <>
      <RejectionCard {...p} />
      <CaseCard {...p} />
      <BankCard {...p} />
      <LoanCard {...p} />
      <PtpCard {...p} />
      <CallHistoryCard {...p} />
      <VisitHistoryCard {...p} />
    </>
  );
}
