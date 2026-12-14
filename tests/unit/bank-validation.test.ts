import { describe, expect, it } from "vitest";
import {
  bankAccountCreateSchema, bankAccountPatchSchema, chequeCreateSchema, chequePatchSchema, CHEQUE_TRANSITIONS, last4, maskAccountNumber,
} from "../../src/lib/validators/bank";

const ok = { accountType: "Savings", bankName: "HDFC Bank", accountHolder: "Ravi Kumar", accountNumber: "123456789012", ifsc: "hdfc0001234", branch: "Pune" };

describe("bank account validation", () => {
  it("accepts a valid account, uppercases the IFSC and strips spaces from the number", () => {
    const r = bankAccountCreateSchema.parse({ ...ok, accountNumber: "1234 5678 9012" });
    expect(r.ifsc).toBe("HDFC0001234");
    expect(r.accountNumber).toBe("123456789012");
  });
  it("rejects bad IFSC, short/long/non-numeric numbers and unknown types", () => {
    expect(bankAccountCreateSchema.safeParse({ ...ok, ifsc: "HDFC1001234" }).success).toBe(false); // 5th char must be 0
    expect(bankAccountCreateSchema.safeParse({ ...ok, ifsc: "HDF0001234" }).success).toBe(false);
    expect(bankAccountCreateSchema.safeParse({ ...ok, accountNumber: "12345678" }).success).toBe(false); // 8 digits
    expect(bankAccountCreateSchema.safeParse({ ...ok, accountNumber: "1".repeat(19) }).success).toBe(false);
    expect(bankAccountCreateSchema.safeParse({ ...ok, accountNumber: "12345678A" }).success).toBe(false);
    expect(bankAccountCreateSchema.safeParse({ ...ok, accountType: "Current" }).success).toBe(false);
    expect(bankAccountCreateSchema.safeParse({ ...ok, accountNumber: "123456789" }).success).toBe(true); // 9 digits is the minimum
    expect(bankAccountCreateSchema.safeParse({ ...ok, accountNumber: "1".repeat(18) }).success).toBe(true);
  });
  it("patch needs at least one field and cannot change the account type", () => {
    expect(bankAccountPatchSchema.safeParse({}).success).toBe(false);
    expect(bankAccountPatchSchema.safeParse({ bankName: "ICICI Bank" }).success).toBe(true);
    expect("accountType" in bankAccountPatchSchema.parse({ bankName: "ICICI Bank", accountType: "Salary" })).toBe(false);
  });
  it("masks to the last four digits only, whatever the length", () => {
    expect(maskAccountNumber("123456789012")).toBe("XXXXXX9012");
    expect(maskAccountNumber("123456789")).toBe("XXXXXX6789");
    expect(maskAccountNumber("123456789012345678")).toBe("XXXXXX5678");
    expect(last4("123456789012")).toBe("9012");
  });
});

describe("cheque validation", () => {
  it("needs a 6-digit number and a purpose; amount is converted to paise", () => {
    const r = chequeCreateSchema.parse({ chequeNo: "000123", purpose: "EMI", amount: "15,000.50", chequeDate: "2026-12-20" });
    expect(r.amount).toBe(1500050);
    expect(r.remarks).toBe("");
    expect(chequeCreateSchema.safeParse({ chequeNo: "12345", purpose: "EMI" }).success).toBe(false);
    expect(chequeCreateSchema.safeParse({ chequeNo: "1234567", purpose: "EMI" }).success).toBe(false);
    expect(chequeCreateSchema.safeParse({ chequeNo: "12345a", purpose: "EMI" }).success).toBe(false);
    expect(chequeCreateSchema.safeParse({ chequeNo: "123456", purpose: "" }).success).toBe(false);
    expect(chequeCreateSchema.safeParse({ chequeNo: "123456", purpose: "EMI", amount: "0" }).success).toBe(false);
    expect(chequeCreateSchema.safeParse({ chequeNo: "123456", purpose: "EMI", amount: "-5" }).success).toBe(false);
    expect(chequeCreateSchema.safeParse({ chequeNo: "123456", purpose: "EMI", chequeDate: "20-12-2026" }).success).toBe(false);
    expect(chequeCreateSchema.safeParse({ chequeNo: "123456", purpose: "Security", amount: null, chequeDate: null }).success).toBe(true);
  });
  it("patch cannot change the cheque number and needs one field", () => {
    expect(chequePatchSchema.safeParse({}).success).toBe(false);
    expect(chequePatchSchema.safeParse({ status: "Teleported" }).success).toBe(false);
    expect("chequeNo" in chequePatchSchema.parse({ status: "Presented", chequeNo: "999999" })).toBe(false);
  });
  it("status transitions: Held → Presented → Cleared|Returned, Held → Returned, final states are final", () => {
    expect(CHEQUE_TRANSITIONS.Held).toEqual(["Presented", "Returned"]);
    expect(CHEQUE_TRANSITIONS.Presented).toEqual(["Cleared", "Returned"]);
    expect(CHEQUE_TRANSITIONS.Cleared).toEqual([]);
    expect(CHEQUE_TRANSITIONS.Returned).toEqual([]);
  });
});
