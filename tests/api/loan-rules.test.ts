import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "./helpers";
import { BASE_PERMS, istDay, loginAdmin, makeAgent, makeInquiry, makeLoan } from "./loan-helpers";

let admin: Client;
let agent: { client: Client; uid: string };
const OFF = { lateFee: { mode: "OFF", value: 0, graceDays: 0 }, foreclosureChargePct: 0, extensionFee: { mode: "OFF", value: 0 } };

async function putRules(c: Client, loanRules: unknown) {
  const cur = (await c.get("/api/settings")).data;
  return c.req("PUT", "/api/settings", { ...cur, loanRules });
}

beforeAll(async () => {
  admin = await loginAdmin();
  agent = await makeAgent(admin, "R", [...BASE_PERMS, "loans.view"]);
});
afterAll(async () => { await putRules(admin, OFF); });

describe("loan pricing rules (admin-configured)", () => {
  it("defaults to OFF and only admins can change them; invalid values are rejected", async () => {
    expect((await admin.get("/api/settings")).data.loanRules.lateFee.mode).toBe("OFF");
    expect((await putRules(agent.client, OFF)).status).toBe(403);
    expect((await putRules(admin, { ...OFF, lateFee: { mode: "PERCENT", value: 150, graceDays: 0 } })).status).toBe(400);
    expect((await putRules(admin, { ...OFF, foreclosureChargePct: -1 })).status).toBe(400);
  });
  it("late fee shows on overdue EMIs after grace, is informational, and disappears when OFF", async () => {
    const inq = await makeInquiry(admin, agent.client, "Approved");
    expect((await admin.post("/api/emis", { inquiryId: inq, dueDate: istDay(-10), amount: "1000", count: 1 })).status).toBe(200);
    const feeOf = async () => ((await admin.get(`/api/emis?inquiryId=${inq}`)).data.items[0]);
    expect((await feeOf()).lateFeeMinor).toBe(0);
    expect((await putRules(admin, { ...OFF, lateFee: { mode: "FLAT", value: 100, graceDays: 5 } })).status).toBe(200);
    const e = await feeOf();
    expect(e.lateFeeMinor).toBe(10000);
    expect(e.outstandingMinor).toBe(100000); // balance unchanged
    expect((await putRules(admin, { ...OFF, lateFee: { mode: "FLAT", value: 100, graceDays: 30 } })).status).toBe(200);
    expect((await feeOf()).lateFeeMinor).toBe(0); // inside grace
    await putRules(admin, OFF);
  });
  it("foreclosure quote uses outstanding principal and the configured charge", async () => {
    const inq = await makeInquiry(admin, agent.client, "Approved");
    const loan = await makeLoan(admin, inq, { loanAmount: "12000", tenure: 12, rate: 0, fee: "0" });
    let d = (await admin.get(`/api/loans/${loan.id}`)).data;
    expect(d.foreclosure.outstandingPrincipalMinor).toBe(1200000);
    expect(d.foreclosure.payableMinor).toBe(1200000);
    expect((await putRules(admin, { ...OFF, foreclosureChargePct: 5 })).status).toBe(200);
    d = (await admin.get(`/api/loans/${loan.id}`)).data;
    expect(d.foreclosure.chargeMinor).toBe(60000);
    expect(d.foreclosure.payableMinor).toBe(1260000);
    await putRules(admin, OFF);
  });
});
