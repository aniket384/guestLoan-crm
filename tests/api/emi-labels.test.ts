import { beforeAll, describe, expect, it } from "vitest";
import { Client } from "./helpers";
import { BASE_PERMS, istDay, loginAdmin, makeAgent, makeInquiry, makeLoan, pay } from "./loan-helpers";

let admin: Client;
let agent: { client: Client; uid: string };

beforeAll(async () => {
  admin = await loginAdmin();
  agent = await makeAgent(admin, "L", [...BASE_PERMS, "loans.view"]);
});

describe("manual EMI creation", () => {
  it("continues numbering after existing EMIs and rejects duplicate numbers", async () => {
    const inq = await makeInquiry(admin, agent.client, "Approved");
    const a = await admin.post("/api/emis", { inquiryId: inq, dueDate: istDay(10), amount: "1000", count: 2 });
    expect(a.status).toBe(200);
    const b = await admin.post("/api/emis", { inquiryId: inq, dueDate: istDay(70), amount: "1000", count: 1 });
    expect(b.status).toBe(200);
    const list = (await admin.get(`/api/emis?inquiryId=${inq}&limit=50`)).data.items as { installmentNo: number }[];
    expect(list.map((e) => e.installmentNo).sort()).toEqual([1, 2, 3]);
    const dup = await admin.post("/api/emis", { inquiryId: inq, dueDate: istDay(100), amount: "1000", count: 1, installmentNo: 2 });
    expect(dup.status).toBe(409);
    expect(JSON.stringify(dup.data)).toMatch(/already exists/);
  });
  it("refuses manual EMIs on an inquiry with an active loan", async () => {
    const inq = await makeInquiry(admin, agent.client, "Approved");
    await makeLoan(admin, inq);
    const r = await admin.post("/api/emis", { inquiryId: inq, dueDate: istDay(10), amount: "1000", count: 1 });
    expect(r.status).toBe(409);
    expect(JSON.stringify(r.data)).toMatch(/active loan/);
  });
});

describe("loan labels", () => {
  it("first loan is FRESH; filter by Fresh/Reloan/Extend/Close works", async () => {
    const inq = await makeInquiry(admin, agent.client, "Approved");
    const loan = await makeLoan(admin, inq);
    const d = (await admin.get(`/api/loans/${loan.id}`)).data;
    expect(d.loan.loanType).toBe("FRESH");
    const fresh = (await admin.get(`/api/loans?status=FRESH&inquiryId=${inq}`)).data.items;
    expect(fresh.map((l: { id: string }) => l.id)).toContain(loan.id);
    for (const s of ["RELOAN", "EXTEND"]) {
      const r = (await admin.get(`/api/loans?status=${s}&inquiryId=${inq}`)).data.items;
      expect(r.map((l: { id: string }) => l.id)).not.toContain(loan.id);
    }
  });
  it("loan created while case status is RELOAN is a RELOAN loan", async () => {
    const inq = await makeInquiry(admin, agent.client, "Approved");
    expect((await admin.post(`/api/inquiries/${inq}/case`, { status: "ACTIVE" })).status).toBe(200);
    const c = await admin.post(`/api/inquiries/${inq}/case`, { status: "RELOAN", details: { reloan: { newLoanRequirement: "50000", reloanDate: istDay(0), remarks: "again" } } });
    expect(c.status).toBe(200);
    const loan = await makeLoan(admin, inq);
    expect((await admin.get(`/api/loans/${loan.id}`)).data.loan.loanType).toBe("RELOAN");
  });
});

describe("loan lifecycle: auto-close and reloan", () => {
  it("closes the loan when the last installment is verified, reopens on reversal, then allows a RELOAN loan", async () => {
    const inq = await makeInquiry(admin, agent.client, "Approved");
    const loan = await makeLoan(admin, inq, { loanAmount: "20000", tenure: 2, rate: 12, fee: "0" });
    const sched = (await admin.get(`/api/loans/${loan.id}`)).data.schedule as { id: string; amountMinor: number }[];
    expect(sched).toHaveLength(2);
    const ids: string[] = [];
    for (const r of sched) ids.push(await pay(admin, r.id, String(r.amountMinor / 100)));
    let l = (await admin.get(`/api/loans/${loan.id}`)).data.loan;
    expect(l.status).toBe("CLOSED");
    expect(l.closedAt).toBeTruthy();
    // extension of a closed loan is refused
    expect((await admin.post(`/api/loans/${loan.id}/extensions`, { requestedExtraMonths: 3, proposedEmi: "9000", reason: "late request" })).status).toBeGreaterThanOrEqual(400);
    // reversing a payment reopens it
    expect((await admin.post(`/api/payments/${ids[1]}/reverse`, { reason: "bounced payment" })).status).toBe(200);
    l = (await admin.get(`/api/loans/${loan.id}`)).data.loan;
    expect(l.status).toBe("ACTIVE");
    // pay again, closes again, then a new loan for the same customer is a RELOAN
    await pay(admin, sched[1].id, String(sched[1].amountMinor / 100));
    expect((await admin.get(`/api/loans/${loan.id}`)).data.loan.status).toBe("CLOSED");
    const second = await makeLoan(admin, inq, { loanAmount: "30000", tenure: 3, fee: "0" });
    expect((await admin.get(`/api/loans/${second.id}`)).data.loan.loanType).toBe("RELOAN");
  });
});

describe("correcting a wrongly entered EMI", () => {
  it("edits amount/date/number, blocks duplicates, and refuses edits once payments exist or the EMI belongs to a loan", async () => {
    const inq = await makeInquiry(admin, agent.client, "Approved");
    expect((await admin.post("/api/emis", { inquiryId: inq, dueDate: istDay(20), amount: "1000", count: 3 })).status).toBe(200);
    const list = async () => (await admin.get(`/api/emis?inquiryId=${inq}&limit=50`)).data.items as { id: string; installmentNo: number; amountMinor: number; dueDate: string }[];
    const [e1, e2] = (await list()).sort((a, b) => a.installmentNo - b.installmentNo);
    // correct amount + date
    expect((await admin.patch(`/api/emis/${e1.id}`, { amount: "1500", dueDate: istDay(25) })).status).toBe(200);
    const after = (await list()).find((e) => e.id === e1.id)!;
    expect(after.amountMinor).toBe(150000);
    expect(after.dueDate).toBe(istDay(25));
    // renumber to a free number OK, to a taken number 409
    expect((await admin.patch(`/api/emis/${e1.id}`, { installmentNo: 9 })).status).toBe(200);
    expect((await admin.patch(`/api/emis/${e1.id}`, { installmentNo: e2.installmentNo })).status).toBe(409);
    // an EMI with a payment cannot be edited
    await pay(admin, e2.id, "500", { verify: false });
    const blocked = await admin.patch(`/api/emis/${e2.id}`, { amount: "2000" });
    expect(blocked.status).toBe(409);
    expect((await admin.del(`/api/emis/${e2.id}`)).status).toBe(409);
    // loan schedule rows are managed by the loan
    const loanInq = await makeInquiry(admin, agent.client, "Approved");
    const loan = await makeLoan(admin, loanInq);
    const row = (await admin.get(`/api/loans/${loan.id}`)).data.schedule[0];
    expect((await admin.patch(`/api/emis/${row.id}`, { amount: "1" })).status).toBe(409);
    expect((await admin.del(`/api/emis/${row.id}`)).status).toBe(409);
    // an agent without manage_emi cannot edit
    expect((await agent.client.patch(`/api/emis/${e1.id}`, { amount: "1" })).status).toBe(403);
  });
});
