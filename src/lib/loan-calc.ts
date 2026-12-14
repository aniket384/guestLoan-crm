/**
 * Pure loan arithmetic (no I/O). Money is integer minor units (paise).
 *
 * Interest method: FLAT RATE (confirmed by the business):
 *   total interest = principal × annualRatePct / 100 × tenureMonths / 12
 *   total payable  = principal + total interest
 * Principal and interest are each split evenly over the installments; the LAST installment absorbs the rounding
 * remainder, so both components (and therefore the total) add up exactly.
 */

export type ScheduleRow = { installmentNo: number; principalMinor: number; interestMinor: number; amountMinor: number };

export function flatInterestMinor(principalMinor: number, annualRatePct: number, tenureMonths: number): number {
  return Math.round((principalMinor * annualRatePct * tenureMonths) / 1200);
}

/** Even split of `total` into `n` parts; the last part absorbs the remainder. */
export function splitEvenLastAbsorbs(total: number, n: number): number[] {
  const base = Math.floor(total / n);
  return Array.from({ length: n }, (_, i) => (i < n - 1 ? base : total - base * (n - 1)));
}

/** Even split of `total` into `n` parts spreading the remainder over the first parts (every part ≤ ceil(total / n)). */
export function splitEvenFirstAbsorb(total: number, n: number): number[] {
  const base = Math.floor(total / n);
  const rem = total - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < rem ? 1 : 0));
}

export function flatSchedule(principalMinor: number, annualRatePct: number, tenureMonths: number): { rows: ScheduleRow[]; totalInterestMinor: number; totalPayableMinor: number } {
  if (!Number.isInteger(principalMinor) || principalMinor <= 0) throw new Error("principal must be a positive integer");
  if (!Number.isInteger(tenureMonths) || tenureMonths < 1) throw new Error("tenure must be at least 1 month");
  if (!(annualRatePct >= 0)) throw new Error("rate must be zero or positive");
  const totalInterestMinor = flatInterestMinor(principalMinor, annualRatePct, tenureMonths);
  const p = splitEvenLastAbsorbs(principalMinor, tenureMonths);
  const i = splitEvenLastAbsorbs(totalInterestMinor, tenureMonths);
  const rows = p.map((pr, k) => ({ installmentNo: k + 1, principalMinor: pr, interestMinor: i[k], amountMinor: pr + i[k] }));
  return { rows, totalInterestMinor, totalPayableMinor: principalMinor + totalInterestMinor };
}

/** The unpaid share of an installment's principal (proportional to what is still owed on it). */
export function unpaidPrincipalMinor(row: { amountMinor: number; paidMinor: number; principalMinor?: number }): number {
  const outstanding = row.amountMinor - row.paidMinor;
  if (outstanding <= 0 || row.amountMinor <= 0) return 0;
  const principal = row.principalMinor ?? row.amountMinor;
  return Math.round((principal * outstanding) / row.amountMinor);
}

/**
 * Revised installments for an approved extension: `count` installments of exactly `emiMinor`, with the outstanding principal
 * spread over them (remainder over the first installments so no component exceeds the EMI) and interest = EMI − principal part.
 */
export function revisedSchedule(outstandingPrincipalMinor: number, emiMinor: number, count: number): ScheduleRow[] {
  if (count < 1) throw new Error("count must be at least 1");
  const parts = splitEvenFirstAbsorb(outstandingPrincipalMinor, count);
  return parts.map((pr, k) => ({ installmentNo: k + 1, principalMinor: Math.min(pr, emiMinor), interestMinor: emiMinor - Math.min(pr, emiMinor), amountMinor: emiMinor }));
}

/**
 * REFERENCE ONLY. Same flat rate applied to the outstanding principal over the new remaining tenure. Shown beside the approver's
 * entered terms so differences are visible; it is never used to decide anything automatically.
 */
export function extensionReference(outstandingPrincipalMinor: number, annualRatePct: number, newRemainingMonths: number) {
  const interest = flatInterestMinor(outstandingPrincipalMinor, annualRatePct, newRemainingMonths);
  const total = outstandingPrincipalMinor + interest;
  return { referenceEmiMinor: Math.ceil(total / newRemainingMonths), referenceTotalMinor: total, referenceInterestMinor: interest };
}
