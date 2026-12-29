import "@/lib/zod-config";
import { z } from "zod";
import { DOC_STATUSES, INQUIRY_STATUSES } from "@/lib/constants";
import { isDateStr } from "@/lib/dates";
import { PAN_REGEX } from "@/lib/pan";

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
const phone = z.string().trim().regex(/^[0-9+\-\s]{10,15}$/, "Enter a valid mobile number");
const panField = z.string().trim().toUpperCase().regex(PAN_REGEX, "Invalid PAN format (e.g. ABCDE1234F)");

export const loginSessionSchema = z.object({ idToken: z.string().min(10) });

export const customerInputSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(200),
  phone,
  address: z.string().trim().min(5).max(500),
  officeAddress: z.string().trim().max(500).optional().default(""),
  pan: z.union([panField, z.literal("")]).optional().default(""),
  residenceType: z.enum(["Owned", "Rented"]).optional(),
  salaryDate: z.number().int().min(1).max(31).nullable().optional(),
});

/** Patch schema: no defaults, so omitted fields are never overwritten. */
export const customerPatchSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  email: z.string().trim().email().max(200).optional(),
  phone: phone.optional(),
  address: z.string().trim().min(5).max(500).optional(),
  officeAddress: z.string().trim().max(500).optional(),
  pan: z.union([panField, z.literal("")]).optional(),
  residenceType: z.enum(["Owned", "Rented"]).optional(),
  salaryDate: z.number().int().min(1).max(31).nullable().optional(),
});

/** Requested loan amount and customer monthly salary (₹ in, minor units out). Optional at API level; positive when present. */
export const inquiryCreateSchema = z.object({
  customer: customerInputSchema,
  assignedAgentId: z.string().min(1).nullable().optional(),
  loanRequirement: moneyStr.optional(),
  monthlySalary: moneyStr.optional(),
  remarks: z.string().trim().max(2000).optional().default(""),
});

export const inquiryUpdateSchema = z.object({
  customer: customerPatchSchema.optional(),
  loanRequirement: moneyStr.optional(),
  monthlySalary: moneyStr.optional(),
  remarks: z.string().trim().max(2000).optional(),
});

export const assignSchema = z.object({ agentId: z.string().min(1).nullable() });
export const remarkSchema = z.object({ text: z.string().trim().min(1).max(2000) });
export const statusSchema = z.object({
  status: z.enum(INQUIRY_STATUSES),
  remarks: z.string().trim().max(2000).optional().default(""),
});

export const docReviewSchema = z
  .object({
    action: z.enum(["verify", "reject", "request_reupload"]),
    reason: z.string().trim().max(1000).optional(),
  })
  .refine((v) => v.action === "verify" || !!v.reason, { message: "Reason is required", path: ["reason"] });

export const infoSubmitSchema = z.object({ value: z.string().trim().min(1).max(500) });
export const docStatusEnum = z.enum(DOC_STATUSES);

export const agentCreateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email(),
  password: z.string().min(8).max(100),
  phone: z.string().trim().max(20).optional().default(""),
  permissions: z.array(z.string()).optional(),
});
export const agentUpdateSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  email: z.string().trim().toLowerCase().email().max(200).optional(),
  phone: z.string().trim().max(20).optional(),
  active: z.boolean().optional(),
  permissions: z.array(z.string()).optional(),
  password: z.string().min(8).max(100).optional(),
});

export const emiCreateSchema = z.object({
  inquiryId: z.string().min(1),
  dueDate: dateStr,
  amount: moneyStr,
  installmentNo: z.number().int().min(1).max(600).optional(),
  count: z.number().int().min(1).max(60).optional().default(1),
});
export const emiUpdateSchema = z.object({ dueDate: dateStr.optional(), amount: moneyStr.optional(), installmentNo: z.number().int().min(1).max(600).optional() });

export const collectionSchema = z.object({
  emiId: z.string().min(1),
  amount: moneyStr,
  collectedDate: dateStr,
  transactionId: z.string().trim().max(100).optional().default(""),
  platform: z.string().trim().min(1).max(60),
  paymentMode: z.string().trim().min(1).max(60),
  remarks: z.string().trim().max(1000).optional().default(""),
});

export const feeUpdateCreateSchema = z.object({
  title: z.string().trim().min(2).max(160),
  dueDate: dateStr,
  remarks: z.string().trim().max(1000).optional().default(""),
});
export const feeUpdateCompleteSchema = z.object({ updatedDate: dateStr, remarks: z.string().trim().max(1000).optional().default("") });

export const mailRecordSchema = z.object({
  subject: z.string().trim().min(3).max(200),
  body: z.string().trim().min(10).max(5000),
  remarks: z.string().trim().max(1000).optional().default(""),
});

export const settingsSchema = z.object({
  companyName: z.string().trim().min(1).max(100),
  paymentPlatforms: z.array(z.string().trim().min(1).max(60)).min(1).max(30),
  paymentModes: z.array(z.string().trim().min(1).max(60)).min(1).max(30),
  callStatuses: z.array(z.string().trim().min(1).max(60)).min(1).max(30).optional(),
  callFeedback: z.array(z.string().trim().min(1).max(120)).min(1).max(40).optional(),
  rejectionReasons: z.array(z.string().trim().min(1).max(120)).min(1).max(40).optional(),
  loanRules: z.object({
    lateFee: z.object({ mode: z.enum(["OFF", "FLAT", "PERCENT"]), value: z.number().min(0).max(1_000_000), graceDays: z.number().int().min(0).max(365) }).refine((x) => x.mode !== "PERCENT" || x.value <= 100, "Percent must be between 0 and 100"),
    foreclosureChargePct: z.number().min(0).max(100),
    extensionFee: z.object({ mode: z.enum(["OFF", "FLAT", "PERCENT"]), value: z.number().min(0).max(1_000_000) }).refine((x) => x.mode !== "PERCENT" || x.value <= 100, "Percent must be between 0 and 100"),
  }).optional(),
  reminderDaysBefore: z.number().int().min(0).max(30),
  feeReminderDays: z.number().int().min(0).max(60),
  timezone: z.string().min(3).max(60),
});
export const defaulterSearchSchema = z.object({ pan: z.string().trim().toUpperCase().max(10) });
