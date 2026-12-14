import "server-only";
import type { z } from "zod";
import { audit, db, COL, nowIso, plain } from "./base";
import { pageOf, scanAll } from "./paging";
import { todayStr } from "@/lib/dates";
import { ApiError, badRequest, notFound } from "@/lib/auth/guard";
import type { SessionUser } from "@/lib/auth/session";
import type { CallDoc } from "@/lib/types";
import { addHistory, getInquiryRaw } from "./inquiries";
import { getSettings } from "./settings";
import { loanRefFor } from "./visits";
import { followUpState, type FollowUpState, type callCreateSchema, type callFollowUpDoneSchema, type callPatchSchema } from "@/lib/validators/calls";

type CallRaw = CallDoc & { followUpOf?: string | null };
export type CallView = CallRaw & { followUpOpen: boolean; followUpState: FollowUpState | null };

const dayOf = (iso: string, tz: string) => todayStr(tz, new Date(iso));

async function validateLists(callStatus: string, feedback: string) {
  const s = await getSettings();
  if (!s.callStatuses.includes(callStatus)) throw badRequest(`Call status must be one of: ${s.callStatuses.join(", ")}`);
  if (feedback && !s.callFeedback.includes(feedback)) throw badRequest("Customer feedback is not in the configured list");
  return s;
}

async function insertCall(
  actor: SessionUser,
  inquiryId: string,
  input: { callAt?: string; callStatus: string; feedback?: string; followUpDate?: string | null; remarks?: string },
  followUpOf: string | null,
) {
  const inq = await getInquiryRaw(actor, inquiryId);
  const feedback = input.feedback ?? "";
  const settings = await validateLists(input.callStatus, feedback);
  const callAt = input.callAt ? new Date(input.callAt).toISOString() : nowIso();
  if (new Date(callAt).getTime() > Date.now() + 5 * 60_000) throw badRequest("Call time cannot be in the future");
  const followUpDate = input.followUpDate ?? null;
  if (followUpDate && followUpDate < dayOf(callAt, settings.timezone)) throw badRequest("Follow-up date cannot be before the call date");
  const ref = await loanRefFor(inq);
  const agentId = inq.assignedAgentId ?? (actor.role === "ADMIN" ? actor.uid : null);
  const agentName = inq.assignedAgentId ? inq.assignedAgentName : actor.role === "ADMIN" ? actor.name : null;
  const now = nowIso();
  const doc: Omit<CallRaw, "id"> = {
    inquiryId: inq.id, loanId: ref.loanId, loanNo: ref.loanNo, customerId: inq.customerId, customerName: inq.customerName,
    assignedAgentId: agentId, assignedAgentName: agentName, callAt, callStatus: input.callStatus, feedback, followUpDate,
    remarks: input.remarks ?? "", createdBy: actor.uid, createdByName: actor.name, createdAt: now, followUpOf,
  };
  const cref = db().collection(COL.collectionCalls).doc();
  await cref.set(doc);
  await audit(actor, "call.log", "call", cref.id, `Call logged for ${inq.customerName} (${ref.loanNo}): ${input.callStatus}`, { inquiryId: inq.id, feedback, followUpDate, followUpOf });
  await addHistory(inq.id, actor, "call", `Collection call: ${input.callStatus}${feedback ? ` — ${feedback}` : ""}${followUpDate ? ` (follow-up ${followUpDate})` : ""}`);
  return { id: cref.id };
}

export const createCall = (actor: SessionUser, input: z.infer<typeof callCreateSchema>) => insertCall(actor, input.inquiryId, input, null);

async function loadCall(actor: SessionUser, id: string): Promise<CallRaw> {
  const s = await db().collection(COL.collectionCalls).doc(id).get();
  if (!s.exists) throw notFound("Call not found");
  const c = plain<CallRaw>(s.data(), s.id);
  if (actor.role !== "ADMIN" && c.assignedAgentId !== actor.uid && c.createdBy !== actor.uid) throw notFound("Call not found");
  return c;
}

/** Completing a follow-up never edits the old call: it appends a new call that points back to it. */
export async function completeFollowUp(actor: SessionUser, id: string, input: z.infer<typeof callFollowUpDoneSchema>) {
  const prev = await loadCall(actor, id);
  if (!prev.followUpDate) throw badRequest("This call has no follow-up to complete");
  return insertCall(actor, prev.inquiryId, input, prev.id);
}

export type CallFilters = {
  inquiryId?: string; agentId?: string; status?: string; from?: string; to?: string; mine?: boolean;
  followUp?: FollowUpState | "due_or_overdue";
};

/**
 * Append-only log. A follow-up is "open" only while its call is the latest on that inquiry:
 * any later call (including one that completes the follow-up) closes it, without editing history.
 */
export async function listCalls(actor: SessionUser, f: CallFilters, page: { limit: number; offset: number }) {
  const settings = await getSettings();
  const today = todayStr(settings.timezone);
  let q: FirebaseFirestore.Query = db().collection(COL.collectionCalls);
  const scoped = actor.role === "ADMIN" ? f.agentId : actor.uid;
  if (scoped) q = q.where("assignedAgentId", "==", scoped);
  if (f.inquiryId) q = q.where("inquiryId", "==", f.inquiryId);
  const { docs, incomplete } = await scanAll(q);
  const all = docs.map((d) => plain<CallRaw>(d.data(), d.id));
  const latest = new Map<string, string>(); // inquiryId -> createdAt of newest call
  for (const c of all) if ((latest.get(c.inquiryId) ?? "") < c.createdAt) latest.set(c.inquiryId, c.createdAt);
  let views: CallView[] = all.map((c) => {
    const open = !!c.followUpDate && latest.get(c.inquiryId) === c.createdAt;
    return { ...c, followUpOpen: open, followUpState: open ? followUpState(c.followUpDate, today) : null };
  });
  if (f.status) views = views.filter((c) => c.callStatus === f.status);
  if (f.mine) views = views.filter((c) => c.createdBy === actor.uid);
  if (f.from) views = views.filter((c) => dayOf(c.callAt, settings.timezone) >= f.from!);
  if (f.to) views = views.filter((c) => dayOf(c.callAt, settings.timezone) <= f.to!);
  if (f.followUp) {
    views = views.filter((c) => c.followUpOpen && (f.followUp === "due_or_overdue" ? c.followUpState === "due" || c.followUpState === "overdue" : c.followUpState === f.followUp));
    views.sort((a, b) => (a.followUpDate ?? "").localeCompare(b.followUpDate ?? ""));
  } else views.sort((a, b) => b.callAt.localeCompare(a.callAt));
  return { ...pageOf(views, page, incomplete), today };
}

export async function getCall(actor: SessionUser, id: string) {
  return loadCall(actor, id);
}

export async function updateCall(actor: SessionUser, id: string, input: z.infer<typeof callPatchSchema>) {
  const ref = db().collection(COL.collectionCalls).doc(id);
  const settings = await getSettings();
  await db().runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists) throw notFound("Call not found");
    const c = plain<CallRaw>(s.data(), s.id);
    if (actor.role !== "ADMIN" && c.createdBy !== actor.uid) throw notFound("Call not found");
    if (input.followUpDate && input.followUpDate < dayOf(c.callAt, settings.timezone)) throw badRequest("Follow-up date cannot be before the call date");
    const patch: Record<string, unknown> = {};
    if (input.followUpDate !== undefined) patch.followUpDate = input.followUpDate;
    if (input.remarks !== undefined) patch.remarks = input.remarks;
    if (!Object.keys(patch).length) throw new ApiError(400, "Nothing to update");
    tx.update(ref, { ...patch, editedAt: nowIso(), editedBy: actor.uid });
    await audit(actor, "call.update", "call", id, `Call updated for ${c.customerName}`, { before: { followUpDate: c.followUpDate, remarks: c.remarks }, after: patch }, tx);
  });
  return { ok: true };
}
