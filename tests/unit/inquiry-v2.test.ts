import { describe, expect, it } from "vitest";
import { inquiryCreateSchema, inquiryUpdateSchema } from "@/lib/validators";
import { caseChangeSchema, kycSchema, rejectSchema, reopenSchema } from "@/lib/validators/cases";
import { CASE_TRANSITIONS } from "@/lib/constants";

const customer = { name: "Asha Rao", email: "asha@example.com", phone: "9876543210", address: "12 MG Road, Pune" };

describe("inquiry schema v2", () => {
  it("converts rupee inputs to minor units", () => {
    const r = inquiryCreateSchema.parse({ customer, loanRequirement: "2,50,000", monthlySalary: 60000.5 });
    expect(r.loanRequirement).toBe(25000000);
    expect(r.monthlySalary).toBe(6000050);
  });
  it("accepts a form without loan requirement / salary and without PAN, office address, residence type", () => {
    const r = inquiryCreateSchema.parse({ customer });
    expect(r.loanRequirement).toBeUndefined();
    expect(r.customer.pan).toBe("");
  });
  it("still accepts KYC fields on the customer for API clients", () => {
    expect(inquiryCreateSchema.safeParse({ customer: { ...customer, pan: "ABCDE1234F", officeAddress: "HQ", residenceType: "Owned" } }).success).toBe(true);
  });
  it("rejects zero, negative and malformed amounts", () => {
    for (const v of ["0", "-1", "abc", "1.234", ""]) {
      expect(inquiryCreateSchema.safeParse({ customer, loanRequirement: v }).success).toBe(false);
      expect(inquiryUpdateSchema.safeParse({ monthlySalary: v }).success).toBe(false);
    }
  });
});

describe("case schema", () => {
  it("requires status-specific details", () => {
    expect(caseChangeSchema.safeParse({ status: "ACTIVE" }).success).toBe(true);
    expect(caseChangeSchema.safeParse({ status: "RELOAN" }).success).toBe(false);
    expect(caseChangeSchema.safeParse({ status: "RELOAN", details: { reloan: { newLoanRequirement: "250000", reloanDate: "2026-12-01", remarks: "Top-up loan" } } }).success).toBe(true);
    expect(caseChangeSchema.safeParse({ status: "RELOAN", details: { reloan: { newLoanRequirement: "250000", reloanDate: "01-12-2026", remarks: "Top-up loan" } } }).success).toBe(false);
    expect(caseChangeSchema.safeParse({ status: "RELOAN", details: { reloan: { newLoanRequirement: "0", reloanDate: "2026-12-01", remarks: "Top-up loan" } } }).success).toBe(false);
    expect(caseChangeSchema.safeParse({ status: "RELOAN", details: { reloan: { newLoanRequirement: "250000", reloanDate: "2026-12-01", remarks: "" } } }).success).toBe(false);
    expect(caseChangeSchema.safeParse({ status: "PART_CLOSED" }).success).toBe(false);
    expect(caseChangeSchema.safeParse({ status: "PART_CLOSED", details: { partClosed: { amount: "1000", remaining: "0", remarks: "Settled most" } } }).success).toBe(true);
    expect(caseChangeSchema.safeParse({ status: "PART_CLOSED", details: { partClosed: { amount: "0", remaining: "5", remarks: "none" } } }).success).toBe(false);
  });
  it("CLOSED needs a reason and confirm:true", () => {
    const closed = { closed: { reason: "Fully repaid" } };
    expect(caseChangeSchema.safeParse({ status: "CLOSED", details: closed }).success).toBe(false);
    expect(caseChangeSchema.safeParse({ status: "CLOSED", confirm: true }).success).toBe(false);
    expect(caseChangeSchema.safeParse({ status: "CLOSED", confirm: true, details: closed }).success).toBe(true);
  });
  it("PART_PAID is not a case status", () => {
    expect(caseChangeSchema.safeParse({ status: "PART_PAID" }).success).toBe(false);
  });
  it("transition table: closed is terminal, part-closed is not", () => {
    expect(CASE_TRANSITIONS.CLOSED).toEqual([]);
    expect(CASE_TRANSITIONS.PART_CLOSED).toContain("CLOSED");
    expect(CASE_TRANSITIONS.FRESH).not.toContain("PART_CLOSED");
  });
});

describe("rejection and kyc schemas", () => {
  it("validates", () => {
    expect(rejectSchema.safeParse({ reason: "Duplicate inquiry" }).success).toBe(true);
    expect(rejectSchema.safeParse({}).success).toBe(false);
    expect(reopenSchema.safeParse({ reason: "ab" }).success).toBe(false);
    expect(reopenSchema.safeParse({ reason: "Documents arrived" }).success).toBe(true);
    expect(kycSchema.safeParse({ pan: "abcde1234f" }).data?.pan).toBe("ABCDE1234F");
    expect(kycSchema.safeParse({ pan: "BAD" }).success).toBe(false);
    expect(kycSchema.safeParse({ residenceType: "Leased" }).success).toBe(false);
  });
});
