/** Inquiry form v2 (loan requirement, monthly salary, KYC moved off the form) and rejection workflow. */
import { beforeAll, describe, expect, it } from "vitest";
import { ADMIN, Client, uniq } from "./helpers";

const admin = new Client();
const agent = new Client(); // inquiry + application.edit (may reject) but no approve, no cases
const other = new Client(); // another agent
const noEdit = new Client(); // can view/create but NOT application.edit / inquiry.edit
const sfx = uniq();
let agentUid = "";
let panSeq = 0;
const cust = (label: string) => ({ name: `V2 ${label} ${sfx}`, email: `v2_${label}_${sfx}@mail.com`, phone: "9000033333", address: "9 Form Street, Delhi" });
const mk = async (c: Client, label: string, extra: object = {}) => (await c.post("/api/inquiries", { customer: cust(label), ...extra })).data.id as string;
const detail = async (id: string) => (await admin.get(`/api/inquiries/${id}`)).data;

beforeAll(async () => {
  expect((await admin.login(ADMIN.email, ADMIN.password)).status).toBe(200);
  const base = ["inquiry.view", "inquiry.create"];
  agentUid = (await admin.post("/api/agents", { name: `V2 Agent ${sfx}`, email: `v2a_${sfx}@test.com`, password: "AgentPass123", permissions: [...base, "inquiry.edit", "application.view", "application.edit"] })).data.uid;
  await admin.post("/api/agents", { name: `V2 Other ${sfx}`, email: `v2o_${sfx}@test.com`, password: "AgentPass123", permissions: [...base, "inquiry.edit", "application.view", "application.edit"] });
  await admin.post("/api/agents", { name: `V2 NoEdit ${sfx}`, email: `v2n_${sfx}@test.com`, password: "AgentPass123", permissions: [...base] });
  expect((await agent.login(`v2a_${sfx}@test.com`, "AgentPass123")).status).toBe(200);
  expect((await other.login(`v2o_${sfx}@test.com`, "AgentPass123")).status).toBe(200);
  expect((await noEdit.login(`v2n_${sfx}@test.com`, "AgentPass123")).status).toBe(200);
});

describe("loan requirement and monthly salary", () => {
  it("are stored in minor units and returned on detail and list", async () => {
    const id = await mk(agent, "amt", { loanRequirement: "250000", monthlySalary: "60,000.50" });
    const d = await detail(id);
    expect(d.inquiry.loanRequirementMinor).toBe(25000000);
    expect(d.inquiry.monthlySalaryMinor).toBe(6000050);
    const l = (await admin.get(`/api/inquiries?q=${encodeURIComponent(`V2 amt ${sfx}`)}`)).data;
    expect(l.items[0]).toMatchObject({ loanRequirementMinor: 25000000, monthlySalaryMinor: 6000050 });
  });
  it("API stays backward compatible: both fields are optional", async () => {
    const id = await mk(agent, "opt");
    const d = await detail(id);
    expect(d.inquiry.loanRequirementMinor ?? null).toBeNull();
    expect(d.inquiry.monthlySalaryMinor ?? null).toBeNull();
  });
  it("rejects zero, negative, non-numeric and over-precise amounts (400)", async () => {
    for (const bad of ["0", "-5", "abc", "10.999", ""]) {
      expect((await agent.post("/api/inquiries", { customer: cust("bad"), loanRequirement: bad })).status).toBe(400);
      expect((await agent.post("/api/inquiries", { customer: cust("bad"), monthlySalary: bad })).status).toBe(400);
    }
  });
  it("can be edited later; invalid edits are rejected", async () => {
    const id = await mk(agent, "edit", { loanRequirement: "100000", monthlySalary: "40000" });
    expect((await agent.patch(`/api/inquiries/${id}`, { loanRequirement: "150000", monthlySalary: "45000" })).status).toBe(200);
    const d = await detail(id);
    expect(d.inquiry).toMatchObject({ loanRequirementMinor: 15000000, monthlySalaryMinor: 4500000 });
    expect((await agent.patch(`/api/inquiries/${id}`, { loanRequirement: "-1" })).status).toBe(400);
  });
  it("PAN, office address and residence type are still accepted by the API and kept on the customer", async () => {
    const pan = `VTWOA${String(1000 + ++panSeq + Math.floor(Math.random() * 8000))}Z`;
    const id = await mk(admin, "kycold", { customer: { ...cust("kycold"), pan, officeAddress: "Office Park, Gurgaon", residenceType: "Owned" } });
    // customer override above replaced the default customer: re-read
    const d = await detail(id);
    expect(d.customer).toMatchObject({ pan, officeAddress: "Office Park, Gurgaon", residenceType: "Owned" });
    const keys = ((await admin.get(`/api/inquiries/${id}/checklist`)).data.rows as { key: string }[]).map((r) => r.key);
    expect(keys).toContain("res_electricity"); // residence type still drives the checklist
    expect(keys).not.toContain("res_rent");
  });
});

describe("KYC details route", () => {
  it("updates PAN, office address and residence type; the checklist follows the residence type", async () => {
    const id = await mk(agent, "kyc");
    const pan = `VTWOB${String(1000 + Math.floor(Math.random() * 8999))}Y`;
    const r = await agent.patch(`/api/inquiries/${id}/kyc`, { pan, officeAddress: "Tech Park, Bengaluru", residenceType: "Rented" });
    expect(r.status).toBe(200);
    const d = await detail(id);
    expect(d.customer).toMatchObject({ officeAddress: "Tech Park, Bengaluru", residenceType: "Rented" });
    expect(d.customer.hasPan).toBe(true);
    expect(d.customer.pan).toBe(pan); // admin may view the full PAN
    const asAgent = (await agent.get(`/api/inquiries/${id}`)).data;
    expect(asAgent.customer.hasPan).toBe(true);
    expect(asAgent.customer.pan).toBeUndefined(); // agent has no collections.view_full_pan
    const keys = ((await admin.get(`/api/inquiries/${id}/checklist`)).data.rows as { key: string }[]).map((r) => r.key);
    expect(keys).toContain("res_rent");
    expect(keys).not.toContain("res_electricity");
  });
  it("rejects an invalid PAN, requires auth, permission and scope", async () => {
    const id = await mk(agent, "kyc2");
    expect((await agent.patch(`/api/inquiries/${id}/kyc`, { pan: "BAD" })).status).toBe(400);
    expect((await new Client().patch(`/api/inquiries/${id}/kyc`, { officeAddress: "x" })).status).toBe(401);
    expect((await other.patch(`/api/inquiries/${id}/kyc`, { officeAddress: "Elsewhere" })).status).toBe(404);
    const mine = await mk(noEdit, "kyc3");
    expect((await noEdit.patch(`/api/inquiries/${mine}/kyc`, { officeAddress: "Not allowed" })).status).toBe(403);
  });
});

describe("rejection", () => {
  it("lists configurable reasons in settings; a valid reason rejects and records who/when/why", async () => {
    const reasons = (await admin.get("/api/settings")).data.rejectionReasons as string[];
    expect(reasons.length).toBeGreaterThan(0);
    const id = await mk(agent, "r1");
    const r = await agent.post(`/api/inquiries/${id}/reject`, { reason: reasons[0], remarks: "Salary slips look edited" });
    expect(r.status).toBe(200);
    const d = await detail(id);
    expect(d.inquiry.rejected).toBe(true);
    expect(d.inquiry.rejection).toMatchObject({ reason: reasons[0], remarks: "Salary slips look edited", rejectedBy: agentUid, rejectedByName: `V2 Agent ${sfx}` });
    expect(Date.parse(d.inquiry.rejection.rejectedAt)).toBeGreaterThan(0);
  });
  it("an unknown reason is a 400; a missing reason is a 400", async () => {
    const id = await mk(agent, "r2");
    expect((await agent.post(`/api/inquiries/${id}/reject`, { reason: "Because I said so" })).status).toBe(400);
    expect((await agent.post(`/api/inquiries/${id}/reject`, { remarks: "no reason" })).status).toBe(400);
    expect((await detail(id)).inquiry.rejected).toBe(false);
  });
  it("custom reasons added in settings become valid", async () => {
    const s = (await admin.get("/api/settings")).data;
    const custom = `Custom reason ${sfx}`;
    expect((await admin.req("PUT", "/api/settings", { ...s, rejectionReasons: [...s.rejectionReasons, custom] })).status).toBe(200);
    const id = await mk(agent, "r3");
    expect((await agent.post(`/api/inquiries/${id}/reject`, { reason: custom })).status).toBe(200);
  });
  it("rejecting twice is a 409", async () => {
    const id = await mk(agent, "r4");
    expect((await agent.post(`/api/inquiries/${id}/reject`, { reason: "Duplicate inquiry" })).status).toBe(200);
    expect((await agent.post(`/api/inquiries/${id}/reject`, { reason: "Duplicate inquiry" })).status).toBe(409);
  });
  it("needs application.edit and is scoped to the agent's own inquiries", async () => {
    const id = await mk(agent, "r5");
    expect((await noEdit.post(`/api/inquiries/${id}/reject`, { reason: "Duplicate inquiry" })).status).toBe(403);
    expect((await other.post(`/api/inquiries/${id}/reject`, { reason: "Duplicate inquiry" })).status).toBe(404);
    expect((await new Client().post(`/api/inquiries/${id}/reject`, { reason: "Duplicate inquiry" })).status).toBe(401);
    expect((await detail(id)).inquiry.rejected).toBe(false);
  });
  it("an Approved or Completed application cannot be rejected", async () => {
    const id = await mk(agent, "r6");
    expect((await admin.post(`/api/inquiries/${id}/status`, { status: "Approved" })).status).toBe(200);
    expect((await admin.post(`/api/inquiries/${id}/reject`, { reason: "Duplicate inquiry" })).status).toBe(409);
  });
  it("a rejected record cannot be silently approved, moved or reassigned (409)", async () => {
    const id = await mk(agent, "r7");
    expect((await agent.post(`/api/inquiries/${id}/reject`, { reason: "Poor credit history" })).status).toBe(200);
    for (const s of ["Approved", "Completed", "Documentation Pending"]) {
      expect((await admin.post(`/api/inquiries/${id}/status`, { status: s })).status).toBe(409);
    }
    expect((await admin.post(`/api/inquiries/${id}/assign`, { agentId: null })).status).toBe(409);
    const d = await detail(id);
    expect(d.inquiry.status).toBe("In Process");
    expect(d.inquiry.assignedAgentId).toBe(agentUid);
  });
  it("reopen is admin-only, needs a reason, and then status changes work again", async () => {
    const id = await mk(agent, "r8");
    await agent.post(`/api/inquiries/${id}/reject`, { reason: "Incomplete documents", remarks: "Waiting for PAN" });
    expect((await agent.post(`/api/inquiries/${id}/reopen`, { reason: "Documents arrived" })).status).toBe(403);
    expect((await new Client().post(`/api/inquiries/${id}/reopen`, { reason: "Documents arrived" })).status).toBe(401);
    expect((await admin.post(`/api/inquiries/${id}/reopen`, {})).status).toBe(400);
    expect((await admin.post(`/api/inquiries/${id}/reopen`, { reason: "ab" })).status).toBe(400);
    expect((await admin.post(`/api/inquiries/${id}/reopen`, { reason: "Documents arrived" })).status).toBe(200);
    expect((await detail(id)).inquiry.rejected).toBe(false);
    expect((await admin.post(`/api/inquiries/${id}/reopen`, { reason: "Again please" })).status).toBe(409); // not rejected any more
    expect((await admin.post(`/api/inquiries/${id}/status`, { status: "Documentation Pending" })).status).toBe(200);
  });
  it("keeps an append-only history of rejections and reopenings", async () => {
    const id = await mk(agent, "r9");
    await agent.post(`/api/inquiries/${id}/reject`, { reason: "Failed verification", remarks: "Address mismatch" });
    await admin.post(`/api/inquiries/${id}/reopen`, { reason: "Address confirmed" });
    await agent.post(`/api/inquiries/${id}/reject`, { reason: "Customer withdrew" });
    const h = (await agent.get(`/api/inquiries/${id}/rejections`)).data.items;
    expect(h.map((x: { action: string; reason: string }) => `${x.action}:${x.reason}`)).toEqual(["REJECT:Customer withdrew", "REOPEN:Address confirmed", "REJECT:Failed verification"]);
    expect(h[2]).toMatchObject({ remarks: "Address mismatch", byName: `V2 Agent ${sfx}` });
    expect((await other.get(`/api/inquiries/${id}/rejections`)).status).toBe(404);
    expect((await new Client().get(`/api/inquiries/${id}/rejections`)).status).toBe(401);
  });
  it("list filter: rejected only / not rejected", async () => {
    const id = await mk(agent, "r10");
    await agent.post(`/api/inquiries/${id}/reject`, { reason: "Duplicate inquiry" });
    const yes = (await admin.get(`/api/inquiries?rejected=true&agentId=${agentUid}&limit=100`)).data.items;
    const no = (await admin.get(`/api/inquiries?rejected=false&agentId=${agentUid}&limit=100`)).data.items;
    expect(yes.map((i: { id: string }) => i.id)).toContain(id);
    expect(no.map((i: { id: string }) => i.id)).not.toContain(id);
    expect(yes.every((i: { rejected?: boolean }) => i.rejected === true)).toBe(true);
  });
});
