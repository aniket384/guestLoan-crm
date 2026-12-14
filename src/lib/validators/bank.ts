import "@/lib/zod-config";
import { z } from "zod";
import { isDateStr } from "@/lib/dates";

export const BANK_ACCOUNT_TYPES = ["Savings", "Salary"] as const;
export const CHEQUE_STATUSES = ["Held", "Presented", "Cleared", "Returned"] as const;
export type ChequeStatus = (typeof CHEQUE_STATUSES)[number];
/** Held → Presented → Cleared | Returned, and Held → Returned. Cleared and Returned are final. */
export const CHEQUE_TRANSITIONS: Record<ChequeStatus, ChequeStatus[]> = {
  Held: ["Presented", "Returned"],
  Presented: ["Cleared", "Returned"],
  Cleared: [],
  Returned: [],
};

export const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;
export const ACCOUNT_NUMBER_REGEX = /^\d{9,18}$/;
export const CHEQUE_NO_REGEX = /^\d{6}$/;

/** Spaces and dashes are tolerated when typing an account number; they are stripped before validation. */
const accountNumber = z.string().trim().transform((s) => s.replace(/[\s-]/g, "")).pipe(z.string().regex(ACCOUNT_NUMBER_REGEX, "Account number must be 9 to 18 digits"));
const ifsc = z.string().trim().toUpperCase().regex(IFSC_REGEX, "Invalid IFSC (e.g. HDFC0001234)");
const dateStr = z.string().refine(isDateStr, "Use YYYY-MM-DD");
const money = z.union([z.string(), z.number()]).transform((v, ctx) => {
  const s = String(v).trim().replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(s) || Number(s) <= 0) {
    ctx.addIssue({ code: "custom", message: "Enter a positive amount (max 2 decimals)" });
    return z.NEVER;
  }
  const [w, f = ""] = s.split(".");
  return Number(w) * 100 + Number(f.padEnd(2, "0"));
});

export const bankAccountCreateSchema = z.object({
  accountType: z.enum(BANK_ACCOUNT_TYPES),
  bankName: z.string().trim().min(2).max(80),
  accountHolder: z.string().trim().min(2).max(120),
  accountNumber,
  ifsc,
  branch: z.string().trim().max(100).optional().default(""),
});

/** The account type is fixed after creation (one Savings and one Salary account per inquiry). */
export const bankAccountPatchSchema = z
  .object({
    bankName: z.string().trim().min(2).max(80).optional(),
    accountHolder: z.string().trim().min(2).max(120).optional(),
    accountNumber: accountNumber.optional(),
    ifsc: ifsc.optional(),
    branch: z.string().trim().max(100).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");

export const chequeCreateSchema = z.object({
  chequeNo: z.string().trim().regex(CHEQUE_NO_REGEX, "Cheque number must be 6 digits"),
  chequeDate: dateStr.nullable().optional(),
  amount: money.nullable().optional(),
  purpose: z.string().trim().min(2).max(60),
  remarks: z.string().trim().max(500).optional().default(""),
});

export const chequePatchSchema = z
  .object({
    status: z.enum(CHEQUE_STATUSES).optional(),
    chequeDate: dateStr.nullable().optional(),
    amount: money.nullable().optional(),
    purpose: z.string().trim().min(2).max(60).optional(),
    remarks: z.string().trim().max(500).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");

export const maskAccountNumber = (n: string) => `XXXXXX${n.slice(-4)}`;
export const last4 = (n: string) => n.slice(-4);
