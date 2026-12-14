import "@/lib/zod-config";
import { z } from "zod";
import { PAYMENT_STATUSES, PTP_STATUSES } from "@/lib/constants";
import { isDateStr } from "@/lib/dates";
import { pageParams } from "@/lib/services/paging";

const dateStr = z.string().refine(isDateStr, "Use YYYY-MM-DD");
const moneyStr = z.union([z.string(), z.number()]).transform((v, ctx) => {
  const s = String(v).trim().replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(s) || Number(s) <= 0) {
    ctx.addIssue({ code: "custom", message: "Enter a positive amount (max 2 decimals)" });
    return z.NEVER;
  }
  const [w, f = ""] = s.split(".");
  return Number(w) * 100 + Number(f.padEnd(2, "0"));
});

export const paymentListQuery = z.object({
  status: z.enum(PAYMENT_STATUSES).optional(),
  emiId: z.string().min(1).optional(),
  inquiryId: z.string().min(1).optional(),
  ...pageParams(100),
});
export const paymentReasonSchema = z.object({ reason: z.string().trim().min(3, "Enter a reason (min 3 characters)").max(1000) });

export const ptpCreateSchema = z.object({
  emiId: z.string().min(1),
  ptpDate: dateStr,
  promisedAmount: moneyStr,
  remarks: z.string().trim().max(1000).optional().default(""),
});
export const ptpUpdateSchema = z.object({
  action: z.enum(["follow_up", "cancel"]),
  followUpStatus: z.string().trim().max(200).optional(),
  remarks: z.string().trim().max(1000).optional().default(""),
});
export const ptpListQuery = z.object({
  status: z.enum([...PTP_STATUSES]).optional(),
  inquiryId: z.string().min(1).optional(),
  emiId: z.string().min(1).optional(),
  agentId: z.string().min(1).optional(),
  ...pageParams(100),
});
