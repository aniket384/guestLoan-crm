import { beforeAll, describe, expect, it } from "vitest";
import { Client } from "./helpers";
import { BASE_PERMS, istDay, loginAdmin, makeAgent, makeInquiry, makeLoan } from "./loan-helpers";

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
