import { describe, expect, it } from "vitest";
import { extensionReference, flatInterestMinor, flatSchedule, revisedSchedule, splitEvenFirstAbsorb, splitEvenLastAbsorbs, unpaidPrincipalMinor } from "@/lib/loan-calc";
import { loanCreateSchema } from "@/lib/validators/loans";

const sum = (a: number[]) => a.reduce((s, x) => s + x, 0);

describe("flat-rate schedule", () => {
  it("computes interest = principal × rate × years and sums exactly", () => {
    const s = flatSchedule(120_000_00, 12, 12); // ₹1,20,000 at 12% flat for 1 year
    expect(s.totalInterestMinor).toBe(14_400_00);
    expect(s.totalPayableMinor).toBe(134_400_00);
    expect(s.rows).toHaveLength(12);
    expect(sum(s.rows.map((r) => r.principalMinor))).toBe(120_000_00);
    expect(sum(s.rows.map((r) => r.interestMinor))).toBe(14_400_00);
    expect(sum(s.rows.map((r) => r.amountMinor))).toBe(134_400_00);
    expect(s.rows.every((r) => r.amountMinor === r.principalMinor + r.interestMinor)).toBe(true);
  });
  it("last installment absorbs rounding; all components stay non-negative", () => {
    for (const [p, r, n] of [[100_00, 10, 3], [10_001, 7.5, 7], [999_99, 13.25, 11], [101, 1, 3], [5, 99, 4]] as const) {
      const s = flatSchedule(p, r, n);
      expect(sum(s.rows.map((x) => x.principalMinor))).toBe(p);
      expect(sum(s.rows.map((x) => x.amountMinor))).toBe(s.totalPayableMinor);
      expect(s.rows.every((x) => x.principalMinor >= 0 && x.interestMinor >= 0)).toBe(true);
      const regular = s.rows.slice(0, -1).map((x) => x.amountMinor);
      expect(new Set(regular).size).toBeLessThanOrEqual(1); // every installment but the last is identical
    }
  });
  it("tenure of one month is a single installment", () => {
    const s = flatSchedule(50_000_00, 12, 1);
    expect(s.rows).toHaveLength(1);
    expect(s.rows[0].amountMinor).toBe(50_000_00 + 500_00);
  });
  it("zero rate means no interest", () => {
    const s = flatSchedule(100_000_00, 0, 10);
    expect(s.totalInterestMinor).toBe(0);
    expect(sum(s.rows.map((r) => r.amountMinor))).toBe(100_000_00);
    expect(s.rows.every((r) => r.interestMinor === 0)).toBe(true);
  });
  it("rejects invalid inputs", () => {
    expect(() => flatSchedule(0, 10, 12)).toThrow();
    expect(() => flatSchedule(100, 10, 0)).toThrow();
    expect(() => flatSchedule(100, -1, 12)).toThrow();
    expect(() => flatSchedule(100.5, 10, 12)).toThrow();
  });
  it("interest helper rounds to a whole minor unit", () => {
    expect(flatInterestMinor(100_00, 10, 3)).toBe(250);
    expect(Number.isInteger(flatInterestMinor(12_345, 7.7, 5))).toBe(true);
  });
});

describe("splits", () => {
  it("last-absorbs and first-absorb keep the total", () => {
    expect(splitEvenLastAbsorbs(10, 3)).toEqual([3, 3, 4]);
    expect(splitEvenFirstAbsorb(10, 3)).toEqual([4, 3, 3]);
    expect(sum(splitEvenFirstAbsorb(1001, 7))).toBe(1001);
  });
});

describe("extension helpers", () => {
  it("unpaid principal is proportional to what is still owed on the row", () => {
    expect(unpaidPrincipalMinor({ amountMinor: 1000, paidMinor: 0, principalMinor: 800 })).toBe(800);
    expect(unpaidPrincipalMinor({ amountMinor: 1000, paidMinor: 500, principalMinor: 800 })).toBe(400);
    expect(unpaidPrincipalMinor({ amountMinor: 1000, paidMinor: 1000, principalMinor: 800 })).toBe(0);
  });
  it("revised schedule: exact EMI per row, principal sums to the outstanding principal, no negative interest", () => {
    const rows = revisedSchedule(90_001, 10_000, 10);
    expect(rows).toHaveLength(10);
    expect(rows.every((r) => r.amountMinor === 10_000 && r.interestMinor >= 0 && r.principalMinor <= 10_000)).toBe(true);
    expect(sum(rows.map((r) => r.principalMinor))).toBe(90_001);
  });
  it("reference calculation applies the same flat rate to outstanding principal over the new tenure", () => {
    const r = extensionReference(60_000_00, 12, 12);
    expect(r.referenceInterestMinor).toBe(7_200_00);
    expect(r.referenceEmiMinor).toBe(Math.ceil(67_200_00 / 12));
  });
});

describe("loan create validation", () => {
  const ok = { inquiryId: "i1", loanAmount: "100000", disbursedAmount: "99000", disbursementDate: "2026-01-01", processingFee: "1000", annualRatePct: 12, tenureMonths: 12, firstEmiDate: "2026-02-01" };
  it("accepts a valid body and converts money to minor units", () => {
    const r = loanCreateSchema.parse(ok);
    expect(r.loanAmount).toBe(100_000_00);
    expect(r.processingFee).toBe(1000_00);
  });
  it("rejects bad tenure, rate, dates and disbursed > loan", () => {
    expect(loanCreateSchema.safeParse({ ...ok, tenureMonths: 0 }).success).toBe(false);
    expect(loanCreateSchema.safeParse({ ...ok, tenureMonths: 121 }).success).toBe(false);
    expect(loanCreateSchema.safeParse({ ...ok, annualRatePct: -1 }).success).toBe(false);
    expect(loanCreateSchema.safeParse({ ...ok, firstEmiDate: "2025-12-31" }).success).toBe(false);
    expect(loanCreateSchema.safeParse({ ...ok, firstEmiDate: "2026-02-30" }).success).toBe(false);
    expect(loanCreateSchema.safeParse({ ...ok, disbursedAmount: "100001" }).success).toBe(false);
    expect(loanCreateSchema.safeParse({ ...ok, loanAmount: "0" }).success).toBe(false);
  });
});
