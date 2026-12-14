import { beforeAll, describe, expect, it } from "vitest";
import { Client } from "./helpers";
import { BASE_PERMS, istDay, loanDetail, loginAdmin, makeAgent, makeInquiry, makeLoan, pay } from "./loan-helpers";

let admin: Client;
let agentA: { client: Client; uid: string };
let agentB: { client: Client; uid: string };
let agentC: { client: Client; uid: string };
let inqA = ""; // approved, assigned to A
let loanA = { id: "", loanNo: "" };

beforeAll(async () => {
  admin = await loginAdmin();
  agentA = await makeAgent(admin, "A", [...BASE_PERMS, "loans.view", "loans.extend_request"]);
  agentB = await makeAgent(admin, "B", [...BASE_PERMS, "loans.view"]);
  agentC = await makeAgent(admin, "C", BASE_PERMS); // no loan permissions
  inqA = await makeInquiry(admin, agentA.client, "Approved");
});

describe("loan creation", () => {
  it("rejects loans for inquiries that are not Approved/Completed", async () => {
    const early = await makeInquiry(admin, agentA.client, "In Process");
    const r = await admin.post("/api/loans", { inquiryId: early, loanAmount: "50000", disbursedAmount: "50000", disbursementDate: istDay(-1), annualRatePct: 10, tenureMonths: 6, firstEmiDate: istDay(5) });
    expect(r.status).toBe(400);
    expect(JSON.stringify(r.data)).toMatch(/Approved or Completed/);
  });
  it("is admin-permission only: agents without loans.manage get 403", async () => {
    const r = await agentA.client.post("/api/loans", { inquiryId: inqA, loanAmount: "50000", disbursedAmount: "50000", disbursementDate: istDay(-1), annualRatePct: 10, tenureMonths: 6, firstEmiDate: istDay(5) });
    expect(r.status).toBe(403);
  });
  it("validates input (tenure, rate, dates, disbursed > loan, unknown inquiry)", async () => {
    const base = { inquiryId: inqA, loanAmount: "50000", disbursedAmount: "50000", disbursementDate: istDay(-1), annualRatePct: 10, tenureMonths: 6, firstEmiDate: istDay(5) };
    for (const bad of [{ tenureMonths: 0 }, { tenureMonths: 500 }, { annualRatePct: -5 }, { firstEmiDate: istDay(-30) }, { firstEmiDate: "2026-13-01" }, { disbursedAmount: "60000" }, { loanAmount: "abc" }]) {
      expect((await admin.post("/api/loans", { ...base, ...bad })).status).toBe(400);
    }
    expect((await admin.post("/api/loans", { ...base, inquiryId: "nope" })).status).toBe(404);
  });
  it("creates a loan with a generated number, and refuses a second active loan", async () => {
    loanA = await makeLoan(admin, inqA, { loanAmount: "120000", rate: 12, tenure: 12, firstEmiDate: istDay(10) });
    expect(loanA.loanNo).toMatch(/^LN-\d{6}$/);
    const dup = await admin.post("/api/loans", { inquiryId: inqA, loanAmount: "10000", disbursedAmount: "10000", disbursementDate: istDay(-1), annualRatePct: 10, tenureMonths: 3, firstEmiDate: istDay(5) });
    expect(dup.status).toBe(409);
  });
  it("loan numbers are sequential and unique", async () => {
    const i2 = await makeInquiry(admin, agentB.client, "Completed");
    const l2 = await makeLoan(admin, i2, { tenure: 3 });
    const n = (s: string) => Number(s.slice(3));
    expect(n(l2.loanNo)).toBeGreaterThan(n(loanA.loanNo));
  });
});

describe("loan information page data", () => {
  it("returns the FULL schedule dynamically (12 installments, not three) with exact totals", async () => {
    const d = await loanDetail(admin, loanA.id);
    expect(d.schedule).toHaveLength(12);
    expect(d.firstThree).toHaveLength(3);
    expect(d.loan).toMatchObject({ loanNo: loanA.loanNo, loanAmountMinor: 12_000_000, disbursedAmountMinor: 11_880_000, processingFeeMinor: 120_000, tenureMonths: 12 });
    const sum = (k: "amountMinor" | "principalMinor" | "interestMinor") => d.schedule.reduce((s: number, r: Record<string, number>) => s + r[k], 0);
    expect(sum("principalMinor")).toBe(12_000_000);
    expect(sum("interestMinor")).toBe(1_440_000);
    expect(sum("amountMinor")).toBe(13_440_000);
    expect(d.summary).toMatchObject({ totalLoanAmountMinor: 12_000_000, totalDisbursedMinor: 11_880_000, totalEmiAmountMinor: 13_440_000, totalVerifiedCollectedMinor: 0, remainingOutstandingMinor: 13_440_000, overdueAmountMinor: 0, nextEmiDate: istDay(10) });
  });
  it("row count follows the tenure (5 months → 5 rows)", async () => {
    const i = await makeInquiry(admin, agentA.client, "Approved");
    const l = await makeLoan(admin, i, { loanAmount: "50000", tenure: 5, rate: 0 });
    const d = await loanDetail(admin, l.id);
    expect(d.schedule).toHaveLength(5);
    expect(d.summary.totalEmiAmountMinor).toBe(5_000_000);
    expect(d.schedule.every((r: { interestMinor: number }) => r.interestMinor === 0)).toBe(true);
  });
  it("overdue amount and next EMI come from stored records", async () => {
    const i = await makeInquiry(admin, agentA.client, "Approved");
    const l = await makeLoan(admin, i, { loanAmount: "30000", tenure: 3, rate: 0, disbursementDate: istDay(-50), firstEmiDate: istDay(-40) });
    const d = await loanDetail(admin, l.id);
    const overdue = d.schedule.filter((r: { dueDate: string }) => r.dueDate < d.today);
    expect(overdue.length).toBeGreaterThanOrEqual(1);
    expect(d.summary.overdueAmountMinor).toBe(overdue.reduce((s: number, r: { amountMinor: number }) => s + r.amountMinor, 0));
    expect(d.summary.remainingOutstandingMinor).toBe(3_000_000);
    expect(overdue.every((r: { displayStatus: string }) => r.displayStatus === "Overdue")).toBe(true);
    const upcoming = d.schedule.filter((r: { dueDate: string }) => r.dueDate >= d.today).map((r: { dueDate: string }) => r.dueDate).sort();
    expect(d.summary.nextEmiDate).toBe(upcoming[0] ?? null);
  });
  it("counts only VERIFIED payments, lists payment history, and tracks balances", async () => {
    const d0 = await loanDetail(admin, loanA.id);
    const emi1 = d0.schedule[0];
    const payId = await pay(admin, emi1.id, "5000", { verify: false });
    const d1 = await loanDetail(admin, loanA.id);
    const line = d1.schedule[0].payments.find((p: { id: string }) => p.id === payId);
    expect(line).toBeTruthy(); // history shows the payment whatever its verification state
    if (line.verificationStatus === "PENDING_VERIFICATION") {
      expect(d1.summary.totalVerifiedCollectedMinor).toBe(0); // unverified money is not collected
      expect(d1.schedule[0].paidMinor).toBe(0);
      expect((await admin.post(`/api/payments/${payId}/verify`, {})).status).toBe(200);
    }
    const d2 = await loanDetail(admin, loanA.id);
    expect(d2.summary.totalVerifiedCollectedMinor).toBe(500_000);
    expect(d2.summary.remainingOutstandingMinor).toBe(13_440_000 - 500_000);
    expect(d2.schedule[0].paidMinor).toBe(500_000);
    expect(d2.schedule[0].outstandingMinor).toBe(d2.schedule[0].amountMinor - 500_000);
    expect(d2.schedule[0].displayStatus).toBe("Partially Paid");
  });
});

describe("loan authorization and scope", () => {
  it("assigned agent can read; other agents get 404; agent without loans.view gets 403", async () => {
    expect((await agentA.client.get(`/api/loans/${loanA.id}`)).status).toBe(200);
    expect((await agentB.client.get(`/api/loans/${loanA.id}`)).status).toBe(404);
    expect((await agentC.client.get(`/api/loans/${loanA.id}`)).status).toBe(403);
    expect((await agentC.client.get("/api/loans")).status).toBe(403);
  });
  it("list is scoped: agent A sees own loans only, admin sees all", async () => {
    const a = (await agentA.client.get("/api/loans?limit=200")).data;
    expect(a.items.some((l: { id: string }) => l.id === loanA.id)).toBe(true);
    const b = (await agentB.client.get("/api/loans?limit=200")).data;
    expect(b.items.some((l: { id: string }) => l.id === loanA.id)).toBe(false);
    const all = (await admin.get("/api/loans?limit=500")).data;
    expect(all.items.length).toBeGreaterThanOrEqual(a.items.length + b.items.length);
    expect(all.meta).toBeTruthy();
  });
  it("inquiry lookup returns eligibility; foreign inquiry is 404 for an agent", async () => {
    const withLoan = (await agentA.client.get(`/api/loans?inquiryId=${inqA}`)).data;
    expect(withLoan.items).toHaveLength(1);
    expect(withLoan.eligibility.eligible).toBe(false);
    const fresh = await makeInquiry(admin, agentA.client, "Approved");
    expect((await agentA.client.get(`/api/loans?inquiryId=${fresh}`)).data.eligibility.eligible).toBe(true);
    expect((await agentB.client.get(`/api/loans?inquiryId=${fresh}`)).status).toBe(404);
  });
  it("every loan endpoint requires authentication", async () => {
    const anon = new Client();
    for (const [m, p] of [["GET", "/api/loans"], ["POST", "/api/loans"], ["GET", `/api/loans/${loanA.id}`], ["GET", `/api/loans/${loanA.id}/extensions`], ["POST", `/api/loans/${loanA.id}/extensions`], ["GET", "/api/extensions"]] as const) {
      expect((await anon.req(m, p, m === "POST" ? {} : undefined)).status, `${m} ${p}`).toBe(401);
    }
  });
});
