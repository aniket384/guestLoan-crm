import "@/lib/zod-config";
import { z } from "zod";
import { isDateStr } from "@/lib/dates";

const dateStr = z.string().refine(isDateStr, "Use YYYY-MM-DD");
const money = (allowZero: boolean) =>
  z.union([z.string(), z.number()]).transform((v, ctx) => {
    const s = String(v).trim().replace(/,/g, "");
    if (!/^\d+(\.\d{1,2})?$/.test(s) || (!allowZero && Number(s) <= 0)) {
      ctx.addIssue({ code: "custom", message: allowZero ? "Enter an amount (max 2 decimals)" : "Enter a positive amount (max 2 decimals)" });
      return z.NEVER;
    }
    const [w, f = ""] = s.split(".");
    return Number(w) * 100 + Number(f.padEnd(2, "0"));
  });

export const MAX_TENURE_MONTHS = 120;
export const MAX_EXTRA_MONTHS = 60;

export const loanCreateSchema = z
  .object({
    inquiryId: z.string().min(1),
    loanAmount: money(false),
    disbursedAmount: money(false),
    disbursementDate: dateStr,
    processingFee: money(true).optional().default(0),
    annualRatePct: z.number().min(0).max(100),
    tenureMonths: z.number().int().min(1).max(MAX_TENURE_MONTHS),
    firstEmiDate: dateStr,
  })
  .refine((v) => v.disbursedAmount <= v.loanAmount, { path: ["disbursedAmount"], message: "Disbursed amount cannot exceed the loan amount" })
  .refine((v) => v.firstEmiDate >= v.disbursementDate, { path: ["firstEmiDate"], message: "First EMI date cannot be before the disbursement date" });

export const extensionCreateSchema = z.object({
  requestedExtraMonths: z.number().int().min(1).max(MAX_EXTRA_MONTHS),
  proposedEmi: money(false),
  reason: z.string().trim().min(3).max(1000),
});
export const extensionUpdateSchema = extensionCreateSchema.partial().refine((v) => Object.keys(v).length > 0, "Nothing to update");
export const extensionApproveSchema = z.object({
  approvedExtraMonths: z.number().int().min(1).max(MAX_EXTRA_MONTHS),
  approvedEmi: money(false),
  remarks: z.string().trim().max(1000).optional().default(""),
});
export const extensionRejectSchema = z.object({ reason: z.string().trim().min(3).max(1000) });
export const extensionCancelSchema = z.object({ reason: z.string().trim().max(1000).optional().default("") });
