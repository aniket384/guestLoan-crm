/** Admin-configurable loan pricing rules. All default to OFF/0: nothing is charged until an admin sets a value in Settings. */
export type FeeMode = "OFF" | "FLAT" | "PERCENT";
export type LoanRules = {
  /** Late fee per overdue EMI. FLAT value is in rupees; PERCENT is a % of that EMI's outstanding amount. Charged once per overdue EMI after `graceDays`. */
  lateFee: { mode: FeeMode; value: number; graceDays: number };
  /** Foreclosure charge as a % of outstanding principal. */
  foreclosureChargePct: number;
  /** Fee when an extension is approved. FLAT in rupees; PERCENT of the outstanding amount at approval. */
  extensionFee: { mode: FeeMode; value: number };
};

export const DEFAULT_LOAN_RULES: LoanRules = {
  lateFee: { mode: "OFF", value: 0, graceDays: 0 },
  foreclosureChargePct: 0,
  extensionFee: { mode: "OFF", value: 0 },
};

/** Fee in minor units for a mode/value over a base amount (minor). */
export function feeMinor(mode: FeeMode, value: number, baseMinor: number): number {
  if (mode === "OFF" || !(value > 0) || baseMinor <= 0 && mode === "PERCENT") return 0;
  return mode === "FLAT" ? Math.round(value * 100) : Math.round((baseMinor * value) / 100);
}

/** Late fee accrued on one EMI. Informational: it never changes the EMI's balance or status. */
export function lateFeeMinor(r: LoanRules, outstandingMinor: number, overdueDays: number): number {
  if (overdueDays <= 0 || overdueDays <= r.lateFee.graceDays || outstandingMinor <= 0) return 0;
  return feeMinor(r.lateFee.mode, r.lateFee.value, outstandingMinor);
}

export type ForeclosureQuote = { outstandingPrincipalMinor: number; outstandingTotalMinor: number; lateFeesMinor: number; chargeMinor: number; payableMinor: number; chargePct: number };
/** Quote to close a loan today: outstanding principal + accrued late fees + foreclosure charge. Informational. */
export function foreclosureQuote(r: LoanRules, outstandingPrincipalMinor: number, outstandingTotalMinor: number, lateFeesMinor: number): ForeclosureQuote {
  const chargeMinor = Math.round((outstandingPrincipalMinor * (r.foreclosureChargePct || 0)) / 100);
  return { outstandingPrincipalMinor, outstandingTotalMinor, lateFeesMinor, chargeMinor, payableMinor: outstandingPrincipalMinor + lateFeesMinor + chargeMinor, chargePct: r.foreclosureChargePct || 0 };
}
