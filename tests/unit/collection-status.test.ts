import { describe, expect, it } from "vitest";
import { decorate, deriveCollectionStatus, isCounted, paymentStatusOf, type EmiDocExt } from "@/lib/services/collections";

const emi = (o: Partial<EmiDocExt> = {}): EmiDocExt => ({
  id: "e1", inquiryId: "i", customerId: "c", customerName: "C", customerPhone: "1", assignedAgentId: "a", assignedAgentName: "A",
  installmentNo: 1, dueDate: "2026-06-10", amountMinor: 500000, paidMinor: 0, open: true, createdAt: "", updatedAt: "", ...o,
});
const T = "2026-06-20";

describe("deriveCollectionStatus", () => {
  it("PAID only when the EMI is closed by verified payments", () => {
    expect(deriveCollectionStatus(emi({ open: false, paidMinor: 500000 }), T)).toBe("PAID");
    expect(deriveCollectionStatus(emi({ paidMinor: 100000 }), T)).not.toBe("PAID");
  });
  it("OVERDUE: past due and nothing verified", () => {
    expect(deriveCollectionStatus(emi(), T)).toBe("OVERDUE");
  });
  it("PART_PAID: part verified, even when past due", () => {
    expect(deriveCollectionStatus(emi({ paidMinor: 200000 }), T)).toBe("PART_PAID");
    expect(deriveCollectionStatus(emi({ paidMinor: 200000, dueDate: "2026-07-10" }), T)).toBe("PART_PAID");
  });
  it("NEW_PTP: an active promise (today or later) wins over OVERDUE and PART_PAID", () => {
    expect(deriveCollectionStatus(emi({ activePtp: { id: "p", date: "2026-06-25", amountMinor: 1 } }), T)).toBe("NEW_PTP");
    expect(deriveCollectionStatus(emi({ activePtp: { id: "p", date: T, amountMinor: 1 }, paidMinor: 100 }), T)).toBe("NEW_PTP");
  });
  it("a missed promise (date in the past) no longer counts as NEW_PTP", () => {
    expect(deriveCollectionStatus(emi({ activePtp: { id: "p", date: "2026-06-15", amountMinor: 1 } }), T)).toBe("OVERDUE");
  });
  it("PAID beats an active promise", () => {
    expect(deriveCollectionStatus(emi({ open: false, activePtp: { id: "p", date: "2026-06-25", amountMinor: 1 } }), T)).toBe("PAID");
  });
  it("not yet due: DUE_TODAY / UPCOMING; superseded installments are never collectable", () => {
    expect(deriveCollectionStatus(emi({ dueDate: T }), T)).toBe("DUE_TODAY");
    expect(deriveCollectionStatus(emi({ dueDate: "2026-07-01" }), T)).toBe("UPCOMING");
    expect(deriveCollectionStatus(emi({ superseded: true, open: false }), T)).toBe("SUPERSEDED");
  });
});

describe("decorate", () => {
  it("a PTP never reduces the outstanding balance", () => {
    const v = decorate(emi({ activePtp: { id: "p", date: "2026-06-25", amountMinor: 500000 } }), T);
    expect(v.outstandingMinor).toBe(500000);
    expect(v.ptpActive).toBe(true);
    expect(v.collectionStatus).toBe("NEW_PTP");
    expect(v.overdue).toBe(true);
    expect(v.overdueDays).toBe(10);
  });
  it("pending (unverified) amounts never change outstanding, only what can still be submitted", () => {
    const v = decorate(emi({ pendingMinor: 200000, paidMinor: 100000 }), T);
    expect(v.outstandingMinor).toBe(400000);
    expect(v.pendingAmountMinor).toBe(200000);
    expect(v.availableMinor).toBe(200000);
    expect(v.collectionStatus).toBe("PART_PAID");
  });
  it("flags a missed promise and keeps legacy display statuses", () => {
    const v = decorate(emi({ activePtp: { id: "p", date: "2026-06-15", amountMinor: 1 } }), T);
    expect(v.ptpMissed).toBe(true);
    expect(v.ptpActive).toBe(false);
    expect(v.displayStatus).toBe("Overdue");
    expect(decorate(emi({ open: false, paidMinor: 500000 }), T).displayStatus).toBe("Paid");
  });
  it("superseded rows report no overdue days", () => {
    const v = decorate(emi({ superseded: true, open: false }), T);
    expect(v.overdueDays).toBe(0);
    expect(v.displayStatus).toBe("Superseded");
  });
});

describe("payment status helpers", () => {
  it("legacy payments (no status) count as VERIFIED", () => {
    expect(paymentStatusOf({})).toBe("VERIFIED");
    expect(isCounted({})).toBe(true);
    expect(isCounted({ verificationStatus: "VERIFIED" })).toBe(true);
    for (const s of ["PENDING_VERIFICATION", "REJECTED", "REVERSED"] as const) expect(isCounted({ verificationStatus: s })).toBe(false);
  });
});
