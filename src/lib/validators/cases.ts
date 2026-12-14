import "@/lib/zod-config";
import { z } from "zod";
import { CASE_STATUSES } from "@/lib/constants";
import { isDateStr } from "@/lib/dates";
import { PAN_REGEX } from "@/lib/pan";

/** ₹ amount (string or number, max 2 decimals) → minor units. Zero is allowed (remaining balance may be 0). */
const rupeesToMinor = z.union([z.string(), z.number()]).transform((v, ctx) => {
  const s = String(v).trim().replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) {
    ctx.addIssue({ code: "custom", message: "Enter an amount (max 2 decimals)" });
    return z.NEVER;
  }
  const [w, f = ""] = s.split(".");
  return Number(w) * 100 + Number(f.padEnd(2, "0"));
});

const text = (min: number, max = 2000) => z.string().trim().min(min).max(max);

export const caseChangeSchema = z
  .object({
    status: z.enum(CASE_STATUSES),
    remarks: z.string().trim().max(2000).optional().default(""),
    /** Explicit authorised confirmation, required for CLOSED. */
    confirm: z.boolean().optional(),
    details: z
      .object({
        reloan: z.object({ newLoanRequirement: rupeesToMinor, reloanDate: z.string().refine(isDateStr, "Use YYYY-MM-DD"), remarks: text(3) }).optional(),
        partClosed: z.object({ amount: rupeesToMinor, remaining: rupeesToMinor, remarks: text(3) }).optional(),
        closed: z.object({ reason: text(3) }).optional(),
      })
      .optional(),
  })
  .superRefine((v, ctx) => {
    const d = v.details;
    if (v.status === "RELOAN") {
      if (!d?.reloan) ctx.addIssue({ code: "custom", path: ["details", "reloan"], message: "Reloan details are required (new loan requirement, reloan date, remarks)" });
      else if (d.reloan.newLoanRequirement <= 0) ctx.addIssue({ code: "custom", path: ["details", "reloan", "newLoanRequirement"], message: "New loan requirement must be greater than zero" });
    }
    if (v.status === "PART_CLOSED") {
      if (!d?.partClosed) ctx.addIssue({ code: "custom", path: ["details", "partClosed"], message: "Part-closure details are required (amount, remaining outstanding, remarks)" });
      else if (d.partClosed.amount <= 0) ctx.addIssue({ code: "custom", path: ["details", "partClosed", "amount"], message: "Partial closure amount must be greater than zero" });
    }
    if (v.status === "CLOSED") {
      if (!d?.closed) ctx.addIssue({ code: "custom", path: ["details", "closed"], message: "A closure reason is required" });
      if (v.confirm !== true) ctx.addIssue({ code: "custom", path: ["confirm"], message: "Closing a case requires explicit confirmation (confirm: true)" });
    }
  });
export type CaseChange = z.infer<typeof caseChangeSchema>;

export const rejectSchema = z.object({ reason: text(1, 200), remarks: z.string().trim().max(2000).optional().default("") });
export const reopenSchema = z.object({ reason: text(3, 1000) });

/** KYC details captured outside the inquiry form (PAN, office address, residence type). */
export const kycSchema = z.object({
  pan: z.union([z.string().trim().toUpperCase().regex(PAN_REGEX, "Invalid PAN format (e.g. ABCDE1234F)"), z.literal("")]).optional(),
  officeAddress: z.string().trim().max(500).optional(),
  residenceType: z.enum(["Owned", "Rented"]).optional(),
});
