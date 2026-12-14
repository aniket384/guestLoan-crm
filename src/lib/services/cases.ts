import "server-only";
import { audit, db, COL, nowIso, plain } from "./base";
import { ApiError, badRequest, forbidden } from "@/lib/auth/guard";
import { can } from "@/lib/auth/permissions";
import type { SessionUser } from "@/lib/auth/session";
import { CASE_TRANSITIONS, type CaseStatus } from "@/lib/constants";
import type { InquiryDoc } from "@/lib/types";
import type { CaseChange } from "@/lib/validators/cases";
import { getInquiryRaw, assertNotRejected } from "./inquiries";
import { getSettings } from "./settings";
import { todayStr } from "@/lib/dates";

export type CaseHistoryRow = {
  id: string; inquiryId: string; from: CaseStatus; to: CaseStatus; remarks: string; details: Record<string, unknown>;
  by: string; byName: string; at: string;
};

export const caseOf = (i: Pick<InquiryDoc, "caseStatus">): CaseStatus => i.caseStatus ?? "FRESH";

export async function getCase(actor: SessionUser, inquiryId: string) {
  const inq = await getInquiryRaw(actor, inquiryId);
  const snap = await db().collection(COL.caseStatusHistory).where("inquiryId", "==", inquiryId).get();
  const history = snap.docs.map((d) => plain<CaseHistoryRow>(d.data(), d.id)).sort((a, b) => b.at.localeCompare(a.at));
  const status = caseOf(inq);
  return {
    status,
    details: inq.caseDetails ?? {},
    assignedAgentId: inq.assignedAgentId,
    assignedAgentName: inq.assignedAgentName,
    allowedNext: CASE_TRANSITIONS[status],
    history,
  };
}

export async function changeCase(actor: SessionUser, inquiryId: string, input: CaseChange) {
  const first = await getInquiryRaw(actor, inquiryId); // scope check (agents: assigned only)
  if (input.status === "PART_CLOSED" || input.status === "CLOSED") {
    if (!can(actor, "cases.approve")) throw forbidden("Missing permission: cases.approve");
  }
  const inqRef = db().collection(COL.inquiries).doc(inquiryId);
  const histRef = db().collection(COL.caseStatusHistory).doc();
  const now = nowIso();
  const today = todayStr((await getSettings()).timezone);
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(inqRef);
    const inq = snap.data() as InquiryDoc;
    if (inq.archived) throw new ApiError(409, "Archived inquiries cannot change case status");
    assertNotRejected(inq);
    const from = caseOf(inq);
    if (from === input.status) throw new ApiError(409, `Case is already ${from}`);
    if (!CASE_TRANSITIONS[from].includes(input.status)) {
      throw new ApiError(409, from === "CLOSED" ? "A closed case cannot be changed" : `Invalid case transition ${from} → ${input.status}`);
    }
    const d = input.details ?? {};
    const details: NonNullable<InquiryDoc["caseDetails"]> = { ...(inq.caseDetails ?? {}) };
    const histDetails: Record<string, unknown> = {};
    if (input.status === "RELOAN" && d.reloan) {
      if (d.reloan.reloanDate > today) throw badRequest("Reloan date cannot be in the future");
      details.reloan = { newLoanRequirementMinor: d.reloan.newLoanRequirement, reloanDate: d.reloan.reloanDate, remarks: d.reloan.remarks };
      histDetails.reloan = details.reloan;
    }
    if (input.status === "PART_CLOSED" && d.partClosed) {
      details.partClosed = {
        amountMinor: d.partClosed.amount, remainingMinor: d.partClosed.remaining, remarks: d.partClosed.remarks,
        approvedBy: actor.uid, approvedByName: actor.name, approvedAt: now,
      };
      histDetails.partClosed = details.partClosed;
    }
    if (input.status === "CLOSED" && d.closed) {
      details.closed = { reason: d.closed.reason, confirmedBy: actor.uid, confirmedByName: actor.name, confirmedAt: now };
      histDetails.closed = details.closed;
    }
    tx.update(inqRef, { caseStatus: input.status, caseDetails: details, updatedAt: now, updatedBy: actor.uid });
    // Append-only history: one new document per change, never updated.
    tx.set(histRef, { inquiryId, inquiryNo: inq.inquiryNo, from, to: input.status, remarks: input.remarks, details: histDetails, by: actor.uid, byName: actor.name, at: now });
    tx.set(inqRef.collection("history").doc(), {
      type: "case", text: `Case status: ${from} → ${input.status}${input.remarks ? ` — ${input.remarks}` : ""}`, by: actor.uid, byName: actor.name, at: now,
    });
    await audit(actor, "case.status", "inquiry", inquiryId, `${inq.inquiryNo}: case ${from} → ${input.status}`, { remarks: input.remarks, details: histDetails }, tx);
  });
  void first;
  return { ok: true, id: histRef.id };
}

void badRequest;
