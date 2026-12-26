import { describe, expect, it } from "vitest";
import { DEFAULT_LOAN_RULES, feeMinor, foreclosureQuote, lateFeeMinor, type LoanRules } from "../../src/lib/loan-rules";

const rules = (p: Partial<LoanRules>): LoanRules => ({ ...DEFAULT_LOAN_RULES, ...p });

describe("loan rules", () => {
  it("charges nothing by default", () => {
    expect(lateFeeMinor(DEFAULT_LOAN_RULES, 100000, 30)).toBe(0);
    expect(foreclosureQuote(DEFAULT_LOAN_RULES, 500000, 560000, 0).payableMinor).toBe(500000);
    expect(feeMinor("OFF", 10, 100000)).toBe(0);
  });
  it("flat late fee applies once after the grace period", () => {
    const r = rules({ lateFee: { mode: "FLAT", value: 250, graceDays: 3 } });
    expect(lateFeeMinor(r, 100000, 3)).toBe(0); // inside grace
    expect(lateFeeMinor(r, 100000, 4)).toBe(25000);
    expect(lateFeeMinor(r, 100000, 60)).toBe(25000); // still once
    expect(lateFeeMinor(r, 0, 10)).toBe(0); // nothing outstanding
    expect(lateFeeMinor(r, 100000, 0)).toBe(0); // not overdue
  });
  it("percent late fee is a % of the outstanding EMI amount", () => {
    expect(lateFeeMinor(rules({ lateFee: { mode: "PERCENT", value: 2, graceDays: 0 } }), 150000, 5)).toBe(3000);
  });
  it("foreclosure = principal + late fees + charge%", () => {
    const q = foreclosureQuote(rules({ foreclosureChargePct: 4 }), 500000, 560000, 5000);
    expect(q.chargeMinor).toBe(20000);
    expect(q.payableMinor).toBe(525000);
  });
  it("extension fee flat or percent", () => {
    expect(feeMinor("FLAT", 500, 999999)).toBe(50000);
    expect(feeMinor("PERCENT", 1.5, 200000)).toBe(3000);
  });
});
