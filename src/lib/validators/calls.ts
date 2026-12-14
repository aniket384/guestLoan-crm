import "@/lib/zod-config";
import { z } from "zod";
import { isDateStr } from "@/lib/dates";

const isoDateTime = z.string().trim().refine((s) => /^\d{4}-\d{2}-\d{2}/.test(s) && !Number.isNaN(Date.parse(s)), "Use an ISO date-time");
const dateStr = z.string().refine(isDateStr, "Use YYYY-MM-DD");

/** callStatus / feedback are validated against the configurable lists in Settings by the service, not hard-coded here. */
export const callCreateSchema = z.object({
  inquiryId: z.string().min(1),
  callAt: isoDateTime.optional(),
  callStatus: z.string().trim().min(1).max(60),
  feedback: z.string().trim().max(120).optional().default(""),
  followUpDate: dateStr.nullable().optional(),
  remarks: z.string().trim().max(2000).optional().default(""),
});

export const callFollowUpDoneSchema = z.object({
  callStatus: z.string().trim().min(1).max(60),
  feedback: z.string().trim().max(120).optional().default(""),
  followUpDate: dateStr.nullable().optional(),
  remarks: z.string().trim().max(2000).optional().default(""),
});

/** Only the follow-up date and remarks may change after a call is logged; status and feedback are history. */
export const callPatchSchema = z
  .object({ followUpDate: dateStr.nullable().optional(), remarks: z.string().trim().max(2000).optional() })
  .refine((v) => v.followUpDate !== undefined || v.remarks !== undefined, "Nothing to update");

export type FollowUpState = "due" | "overdue" | "upcoming";
/** Pure: classify an open follow-up date against today. */
export function followUpState(date: string | null | undefined, today: string): FollowUpState | null {
  if (!date) return null;
  if (date < today) return "overdue";
  if (date === today) return "due";
  return "upcoming";
}
