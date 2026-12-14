import { beforeAll, describe, expect, it } from "vitest";
import { Client } from "./helpers";
import { BASE_PERMS, istDay, loanDetail, loginAdmin, makeAgent, makeInquiry, makeLoan, pay } from "./loan-helpers";

let admin: Client;
let requester: { client: Client; uid: string }; // assigned agent with loans.extend_request
let approver: { client: Client; uid: string }; // agent holding loans.extend_approve
let outsider: { client: Client; uid: string }; // unrelated agent with all loan permissions but not assigned
let plain: { client: Client; uid: string }; // assigned agent with loans.view only
const anon = new Client();

type Row = { id: string; installmentNo: number; amountMinor: number; paidMinor: number; scheduleVersion?: number; open: boolean; superseded?: boolean; dueDate: string; principalMinor: number; interestMinor: number; payments: unknown[] };

async function newLoan(owner: Client, terms: Parameters<typeof makeLoan>[2] = {}) {
  const inq = await makeInquiry(admin, owner, "Approved");
  const loan = await makeLoan(admin, inq, { loanAmount: "60000", tenure: 6, rate: 12, disbursementDate: istDay(-70), firstEmiDate: istDay(-65), ...terms });
  return { inq, ...loan };
}
const draft = (c: Client, loanId: string, body: Record<string, unknown> = {}) => c.post(`/api/loans/${loanId}/extensions`, { requestedExtraMonths: 3, proposedEmi: "9000", reason: "Customer income dip", ...body });
async function toUnderReview(loanId: string, who: Client = requester.client) {
  const d = await draft(who, loanId);
  expect(d.status).toBe(200);
  const id = d.data.id as string;
  expect((await who.post(`/api/extensions/${id}/submit`)).status).toBe(200);
  expect((await admin.post(`/api/extensions/${id}/review`)).status).toBe(200);
  return id;
}

beforeAll(async () => {
  admin = await loginAdmin();
  requester = await makeAgent(admin, "req", [...BASE_PERMS, "loans.view", "loans.extend_request"]);
  approver = await makeAgent(admin, "apr", [...BASE_PERMS, "loans.view", "loans.extend_request", "loans.extend_approve"]);
  outsider = await makeAgent(admin, "out", [...BASE_PERMS, "loans.view", "loans.extend_request", "loans.extend_approve"]);
  plain = await makeAgent(admin, "plain", [...BASE_PERMS, "loans.view"]);
});

describe("request lifecycle", () => {
  it("creates a draft with the loan context filled in, submits, reviews, rejects, and rejection is terminal", async () => {
    const L = await newLoan(requester.client);
    const d = await draft(requester.client, L.id);
    expect(d.status).toBe(200);
    const det = (await requester.client.get(`/api/extensions/${d.data.id}`)).data;
    expect(det.extension).toMatchObject({
      status: "DRAFT", loanNo: L.loanNo, originalLoanAmountMinor: 6_000_000, existingTenureMonths: 6, requestedExtraMonths: 3, proposedEmiMinor: 900_000, reason: "Customer income dip",
      requestedBy: requester.uid, fromScheduleVersion: 1,
    });
    expect(det.extension.outstandingMinor).toBe(6_360_000); // 60000 + 12% flat for 6 months = 63,600
    expect(det.extension.originalStartDate).toBe(istDay(-70));
    expect(det.reference.referenceEmiMinor).toBeGreaterThan(0);
    // approval steps cannot be skipped
    expect((await admin.post(`/api/extensions/${d.data.id}/review`)).status).toBe(409);
    expect((await admin.post(`/api/extensions/${d.data.id}/approve`, { approvedExtraMonths: 3, approvedEmi: "9000" })).status).toBe(409);
    expect((await requester.client.post(`/api/extensions/${d.data.id}/submit`)).status).toBe(200);
    expect((await requester.client.post(`/api/extensions/${d.data.id}/submit`)).status).toBe(409);
    expect((await admin.post(`/api/extensions/${d.data.id}/review`)).status).toBe(200);
    expect((await admin.post(`/api/extensions/${d.data.id}/reject`, {})).status).toBe(400); // reason required
    expect((await admin.post(`/api/extensions/${d.data.id}/reject`, { reason: "Not justified" })).status).toBe(200);
    const after = (await admin.get(`/api/extensions/${d.data.id}`)).data.extension;
    expect(after).toMatchObject({ status: "REJECTED", rejectionReason: "Not justified" });
    expect(after.approvedByName).toBeTruthy();
    for (const p of ["submit", "review", "implement"]) expect((await admin.post(`/api/extensions/${d.data.id}/${p}`)).status, p).toBe(409);
    expect((await admin.post(`/api/extensions/${d.data.id}/approve`, { approvedExtraMonths: 3, approvedEmi: "9000" })).status).toBe(409);
    // after a terminal state a new request is allowed
    expect((await draft(requester.client, L.id)).status).toBe(200);
  });

  it("allows only one open request per loan; edit only while draft; cancel by requester", async () => {
    const L = await newLoan(requester.client);
    const d = await draft(requester.client, L.id);
    expect((await draft(requester.client, L.id)).status).toBe(409);
    expect((await requester.client.patch(`/api/extensions/${d.data.id}`, { requestedExtraMonths: 4, reason: "Updated reason" })).status).toBe(200);
    expect((await requester.client.get(`/api/extensions/${d.data.id}`)).data.extension).toMatchObject({ requestedExtraMonths: 4, reason: "Updated reason" });
    expect((await requester.client.patch(`/api/extensions/${d.data.id}`, {})).status).toBe(400);
    expect((await requester.client.post(`/api/extensions/${d.data.id}/submit`)).status).toBe(200);
    expect((await requester.client.patch(`/api/extensions/${d.data.id}`, { reason: "too late" })).status).toBe(409);
    expect((await requester.client.post(`/api/extensions/${d.data.id}/cancel`, { reason: "No longer needed" })).status).toBe(200);
    expect((await requester.client.post(`/api/extensions/${d.data.id}/cancel`, {})).status).toBe(409); // terminal
    expect((await requester.client.get(`/api/extensions/${d.data.id}`)).data.extension.status).toBe("CANCELLED");
    expect((await draft(requester.client, L.id)).status).toBe(200); // cancelled requests no longer block
  });

  it("validates request fields", async () => {
    const L = await newLoan(requester.client);
    for (const bad of [{ requestedExtraMonths: 0 }, { requestedExtraMonths: 61 }, { requestedExtraMonths: 2.5 }, { proposedEmi: "0" }, { proposedEmi: "abc" }, { reason: "ab" }]) {
      expect((await draft(requester.client, L.id, bad)).status, JSON.stringify(bad)).toBe(400);
    }
    expect((await draft(requester.client, "missing-loan")).status).toBe(404);
  });
});

describe("approval rules", () => {
  it("does not approve automatically and refuses terms that write off the balance", async () => {
    const L = await newLoan(requester.client);
    const id = await toUnderReview(L.id);
    expect((await admin.get(`/api/extensions/${id}`)).data.extension.status).toBe("UNDER_REVIEW");
    expect((await admin.post(`/api/extensions/${id}/approve`, { approvedExtraMonths: 3, approvedEmi: "1000" })).status).toBe(400); // 1000 × 9 < 63,600
    expect((await admin.post(`/api/extensions/${id}/approve`, { approvedExtraMonths: 0, approvedEmi: "9000" })).status).toBe(400);
    expect((await admin.get(`/api/extensions/${id}`)).data.extension.status).toBe("UNDER_REVIEW");
    const ok = await admin.post(`/api/extensions/${id}/approve`, { approvedExtraMonths: 3, approvedEmi: "8000", remarks: "OK with 3 months" });
    expect(ok.status).toBe(200);
    const e = (await admin.get(`/api/extensions/${id}`)).data;
    expect(e.extension).toMatchObject({ status: "APPROVED", approvedExtraMonths: 3, approvedEmiMinor: 800_000, approvalRemarks: "OK with 3 months" });
    expect(e.extension.approvedByName).toBeTruthy();
    expect(e.extension.approvedAt).toBeTruthy();
    expect(e.reference).toMatchObject({ differsFromReference: expect.any(Boolean) }); // reference shown beside approver terms
  });
});

describe("authorization", () => {
  it("enforces permissions and scope on every extension endpoint", async () => {
    const L = await newLoan(requester.client);
    // loans.extend_request required to create / edit / submit
    expect((await draft(plain.client, L.id)).status).toBe(403); // plain agent lacks loans.extend_request
    const L2 = await newLoan(plain.client);
    expect((await draft(plain.client, L2.id)).status).toBe(403); // assigned but lacks loans.extend_request
    expect((await draft(outsider.client, L.id)).status).toBe(404); // permission ok, not assigned
    const d = await draft(requester.client, L.id);
    const id = d.data.id as string;
    expect((await outsider.client.get(`/api/extensions/${id}`)).status).toBe(404);
    expect((await plain.client.post(`/api/extensions/${id}/cancel`, {})).status).toBe(404);
    expect((await requester.client.post(`/api/extensions/${id}/submit`)).status).toBe(200);
    // review / approve / reject / implement need loans.extend_approve
    for (const p of ["review", "reject", "approve", "implement"]) expect((await requester.client.post(`/api/extensions/${id}/${p}`, { reason: "x", approvedExtraMonths: 1, approvedEmi: "9000" })).status, p).toBe(403);
    // an approver that is not assigned to the loan cannot touch it either
    expect((await outsider.client.post(`/api/extensions/${id}/review`)).status).toBe(404);
    expect((await approver.client.get(`/api/extensions/${id}`)).status).toBe(404);
    // cancel: only the requester or admin; assigned-but-different agent is refused
    expect((await admin.post(`/api/extensions/${id}/cancel`, { reason: "admin cancels" })).status).toBe(200);
  });
  it("assigned approver can review/approve/implement; requester cannot implement", async () => {
    const L = await newLoan(approver.client);
    const d = await draft(approver.client, L.id);
    const id = d.data.id as string;
    expect((await approver.client.post(`/api/extensions/${id}/submit`)).status).toBe(200);
    expect((await approver.client.post(`/api/extensions/${id}/review`)).status).toBe(200);
    expect((await approver.client.post(`/api/extensions/${id}/approve`, { approvedExtraMonths: 3, approvedEmi: "9000" })).status).toBe(200);
    expect((await approver.client.post(`/api/extensions/${id}/implement`)).status).toBe(200);
  });
  it("worklist is scoped and every extension endpoint requires authentication", async () => {
    const L = await newLoan(requester.client);
    const d = await draft(requester.client, L.id);
    await requester.client.post(`/api/extensions/${d.data.id}/submit`);
    const mine = (await requester.client.get("/api/extensions?status=SUBMITTED")).data.items;
    expect(mine.some((e: { id: string }) => e.id === d.data.id)).toBe(true);
    const theirs = (await outsider.client.get("/api/extensions?status=SUBMITTED")).data.items;
    expect(theirs.some((e: { id: string }) => e.id === d.data.id)).toBe(false);
    expect((await admin.get("/api/extensions?status=SUBMITTED")).data.items.some((e: { id: string }) => e.id === d.data.id)).toBe(true);
    expect((await admin.get("/api/extensions?status=BOGUS")).status).toBe(400);
    for (const [m, p] of [["GET", "/api/extensions"], ["GET", `/api/extensions/${d.data.id}`], ["PATCH", `/api/extensions/${d.data.id}`], ["POST", `/api/extensions/${d.data.id}/submit`], ["POST", `/api/extensions/${d.data.id}/cancel`], ["POST", `/api/extensions/${d.data.id}/review`], ["POST", `/api/extensions/${d.data.id}/approve`], ["POST", `/api/extensions/${d.data.id}/reject`], ["POST", `/api/extensions/${d.data.id}/implement`]] as const) {
      expect((await anon.req(m, p, m === "GET" ? undefined : {})).status, `${m} ${p}`).toBe(401);
    }
  });
});

describe("implementation: revised schedule, history, preserved payments", () => {
  it("replaces only unpaid installments, keeps the old schedule and every payment, and records history", async () => {
    const L = await newLoan(requester.client); // (60000 + 3600 flat interest) / 6 = 10,600 each; first due 65 days ago
    const d0 = await loanDetail(admin, L.id);
    const rows0: Row[] = d0.schedule;
    expect(rows0).toHaveLength(6);
    expect(d0.summary.overdueAmountMinor).toBeGreaterThan(0);
    // installment 1 fully paid, installment 2 half paid (verified)
    await pay(admin, rows0[0].id, "10600");
    const half = rows0[1].amountMinor / 2 / 100;
    await pay(admin, rows0[1].id, String(half));
    const before = await loanDetail(admin, L.id);
    const collectedBefore = before.summary.totalVerifiedCollectedMinor;
    expect(collectedBefore).toBe(rows0[0].amountMinor + rows0[1].amountMinor / 2);
    const outstandingBefore = before.summary.remainingOutstandingMinor;
    expect(outstandingBefore).toBe(6_360_000 - collectedBefore); // 47,700 still owed
    const unpaidBefore = (before.schedule as Row[]).filter((r) => r.open);
    expect(unpaidBefore).toHaveLength(5);

    const id = await toUnderReview(L.id);
    expect((await admin.post(`/api/extensions/${id}/implement`)).status).toBe(409); // not approved yet
    const emi = "5000"; // 8 installments × 5,000 = 40,000 < 47,700 outstanding → must be refused
    const needed = Math.ceil(outstandingBefore / 100 / 8) + 1;
    expect((await admin.post(`/api/extensions/${id}/approve`, { approvedExtraMonths: 3, approvedEmi: emi })).status).toBe(400); // under-covers the balance
    expect((await admin.post(`/api/extensions/${id}/approve`, { approvedExtraMonths: 3, approvedEmi: String(needed), remarks: "approved" })).status).toBe(200);
    const imp = await admin.post(`/api/extensions/${id}/implement`);
    expect(imp.status).toBe(200);
    expect(imp.data).toMatchObject({ status: "IMPLEMENTED", scheduleVersion: 2 });
    expect((await admin.post(`/api/extensions/${id}/implement`)).status).toBe(409); // cannot implement twice

    const after = await loanDetail(admin, L.id);
    // loan terms updated
    expect(after.loan).toMatchObject({ scheduleVersion: 2, tenureMonths: 9, emiAmountMinor: needed * 100 });
    // historical money is untouched
    expect(after.summary.totalVerifiedCollectedMinor).toBe(collectedBefore);
    const current: Row[] = after.schedule;
    const paidRows = current.filter((r) => !r.open);
    expect(paidRows).toHaveLength(1); // only installment 1 stays as a paid row of the current schedule
    expect(paidRows[0]).toMatchObject({ id: rows0[0].id, paidMinor: rows0[0].amountMinor });
    const fresh = current.filter((r) => r.open);
    expect(fresh).toHaveLength(5 + 3); // remaining 5 + 3 extra months
    expect(fresh.every((r) => r.scheduleVersion === 2 && r.amountMinor === needed * 100 && r.paidMinor === 0)).toBe(true);
    expect(fresh.map((r) => r.installmentNo)).toEqual([2, 3, 4, 5, 6, 7, 8, 9]);
    expect(fresh.reduce((s, r) => s + r.amountMinor, 0)).toBeGreaterThanOrEqual(outstandingBefore); // nothing written off
    expect(fresh.reduce((s, r) => s + r.principalMinor + r.interestMinor, 0)).toBe(fresh.reduce((s, r) => s + r.amountMinor, 0));
    expect(after.summary.remainingOutstandingMinor).toBe(fresh.reduce((s, r) => s + r.amountMinor, 0));
    // the old unpaid rows are preserved as read-only version 1, with the partial payment still attached
    expect(after.previousVersions).toHaveLength(1);
    const old: Row[] = after.previousVersions[0].rows;
    expect(old).toHaveLength(5);
    expect(old.every((r) => r.superseded && !r.open)).toBe(true);
    const partial = old.find((r) => r.id === rows0[1].id)!;
    expect(partial.paidMinor).toBe(rows0[1].amountMinor / 2);
    expect(partial.payments).toHaveLength(1);
    // collection documents were not rewritten: the payment history of installment 1 is intact
    expect(current.find((r) => r.id === rows0[0].id)!.payments).toHaveLength(1);
    // superseded rows are not collectable any more
    const emiList = (await admin.get(`/api/emis?inquiryId=${L.inq}&status=open&limit=100`)).data.items as Row[];
    expect(emiList.some((r) => old.some((o) => o.id === r.id))).toBe(false);
    expect((await admin.post("/api/collections", { emiId: old[0].id, amount: "100", collectedDate: istDay(0), transactionId: "T-OLD-1", platform: "UPI", paymentMode: "UPI" })).status).not.toBe(200);
    // history
    expect(after.extensionHistory).toHaveLength(1);
    expect(after.extensionHistory[0]).toMatchObject({ previousTenureMonths: 6, revisedTenureMonths: 9, previousEmiMinor: 1_060_000, revisedEmiMinor: needed * 100, approvalStatus: "IMPLEMENTED", fromScheduleVersion: 1, toScheduleVersion: 2 });
    expect(after.extensionHistory[0].supersededRows).toHaveLength(5);
    expect(after.extensionHistory[0].approvedByName).toBeTruthy();
    expect(after.extensions[0]).toMatchObject({ status: "IMPLEMENTED", effectiveDate: after.today, fromScheduleVersion: 1, toScheduleVersion: 2 });
    // a later payment lands on the revised schedule and a second extension can be requested
    await pay(admin, fresh[0].id, String(needed));
    const later = await loanDetail(admin, L.id);
    expect(later.summary.totalVerifiedCollectedMinor).toBe(collectedBefore + needed * 100);
    expect((await draft(requester.client, L.id)).status).toBe(200);
  });
});
