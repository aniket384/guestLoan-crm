/** Case management: FRESH → ACTIVE → RELOAN / PART_CLOSED → CLOSED, history, permissions, scope. */
import { beforeAll, describe, expect, it } from "vitest";
import { ADMIN, Client, BASE, uniq } from "./helpers";

const admin = new Client();
const agentA = new Client(); // assigned agent: may update status, may NOT approve part-close / close
const agentB = new Client(); // other agent: can view cases but sees nothing of A's
const agentC = new Client(); // no cases.* permission at all
const sfx = uniq();
let aUid = "";
const mk = async (c: Client, label = "x") => (await c.post("/api/inquiries", { customer: { name: `Case ${label} ${sfx}`, email: `case_${label}_${sfx}@mail.com`, phone: "9000022222", address: "1 Case Street, Pune" } })).data.id as string;
const caseOf = async (id: string) => (await admin.get(`/api/inquiries/${id}/case`)).data;
const setCase = (c: Client, id: string, body: unknown) => c.post(`/api/inquiries/${id}/case`, body);
const reloc = { newLoanRequirement: "250000", reloanDate: "2026-12-01", remarks: "Top-up loan for the same customer" };
const pc = { amount: "5000", remaining: "7500.50", remarks: "Approved by branch head" };

beforeAll(async () => {
  expect((await admin.login(ADMIN.email, ADMIN.password)).status).toBe(200);
  const base = ["inquiry.view", "inquiry.create"];
  const a = await admin.post("/api/agents", { name: `Case A ${sfx}`, email: `casea_${sfx}@test.com`, password: "AgentPass123", permissions: [...base, "cases.view", "cases.update_status"] });
  aUid = a.data.uid;
  await admin.post("/api/agents", { name: `Case B ${sfx}`, email: `caseb_${sfx}@test.com`, password: "AgentPass123", permissions: [...base, "cases.view", "cases.update_status"] });
  await admin.post("/api/agents", { name: `Case C ${sfx}`, email: `casec_${sfx}@test.com`, password: "AgentPass123", permissions: base });
  expect((await agentA.login(`casea_${sfx}@test.com`, "AgentPass123")).status).toBe(200);
  expect((await agentB.login(`caseb_${sfx}@test.com`, "AgentPass123")).status).toBe(200);
  expect((await agentC.login(`casec_${sfx}@test.com`, "AgentPass123")).status).toBe(200);
});

describe("case lifecycle", () => {
  let id = "";
  beforeAll(async () => { id = await mk(agentA, "life"); });

  it("a new inquiry starts as FRESH with the assigned agent shown", async () => {
    const c = await caseOf(id);
    expect(c.status).toBe("FRESH");
    expect(c.assignedAgentId).toBe(aUid);
    expect(c.assignedAgentName).toBe(`Case A ${sfx}`);
    expect(c.allowedNext).toEqual(["ACTIVE", "CLOSED"]);
    expect(c.history).toEqual([]);
  });
  it("FRESH → ACTIVE by the assigned agent; history records who and when", async () => {
    const r = await setCase(agentA, id, { status: "ACTIVE", remarks: "Call done, customer cooperative" });
    expect(r.status).toBe(200);
    const c = await caseOf(id);
    expect(c.status).toBe("ACTIVE");
    expect(c.history[0]).toMatchObject({ from: "FRESH", to: "ACTIVE", remarks: "Call done, customer cooperative", by: aUid, byName: `Case A ${sfx}` });
    expect(Date.parse(c.history[0].at)).toBeGreaterThan(0);
  });
  it("setting the same status is a 409", async () => { expect((await setCase(agentA, id, { status: "ACTIVE" })).status).toBe(409); });
  it("ACTIVE → RELOAN needs details (400), rejects a future date, then stores them", async () => {
    expect((await setCase(agentA, id, { status: "RELOAN" })).status).toBe(400);
    expect((await setCase(agentA, id, { status: "RELOAN", details: { reloan: { newLoanRequirement: "0", reloanDate: "2026-12-01", remarks: "zero" } } })).status).toBe(400);
    expect((await setCase(agentA, id, { status: "RELOAN", details: { reloan: { ...reloc, reloanDate: "2099-01-01" } } })).status).toBe(400); // future date
    expect((await caseOf(id)).status).toBe("ACTIVE");
    expect((await setCase(agentA, id, { status: "RELOAN", remarks: "Customer wants a new loan", details: { reloan: reloc } })).status).toBe(200);
    const c = await caseOf(id);
    expect(c.status).toBe("RELOAN");
    expect(c.details.reloan).toEqual({ newLoanRequirementMinor: 25_000_000, reloanDate: reloc.reloanDate, remarks: reloc.remarks });
  });
  it("RELOAN → ACTIVE is allowed", async () => { expect((await setCase(agentA, id, { status: "ACTIVE" })).status).toBe(200); });
  it("PART_CLOSED needs cases.approve (agent 403), details (400) and stores the approval", async () => {
    expect((await setCase(agentA, id, { status: "PART_CLOSED", details: { partClosed: pc } })).status).toBe(403);
    expect((await setCase(admin, id, { status: "PART_CLOSED" })).status).toBe(400);
    expect((await setCase(admin, id, { status: "PART_CLOSED", details: { partClosed: { ...pc, amount: "0" } } })).status).toBe(400);
    expect((await setCase(admin, id, { status: "PART_CLOSED", remarks: "Part settlement", details: { partClosed: pc } })).status).toBe(200);
    const c = await caseOf(id);
    expect(c.status).toBe("PART_CLOSED");
    expect(c.details.partClosed).toMatchObject({ amountMinor: 500000, remainingMinor: 750050, remarks: pc.remarks, approvedByName: "Test Admin" });
    // a part-closed case is NOT a closed case: it can still go back to ACTIVE
    expect(c.allowedNext).toEqual(["ACTIVE", "CLOSED"]);
    const d = (await admin.get(`/api/inquiries/${id}`)).data.inquiry;
    expect(d.archived).toBe(false);
    expect(d.status).toBe("In Process"); // application status untouched by case changes
  });
  it("PART_CLOSED → CLOSED needs confirm:true and a reason, and cases.approve", async () => {
    expect((await setCase(admin, id, { status: "CLOSED", details: { closed: { reason: "Settled in full" } } })).status).toBe(400); // no confirm
    expect((await setCase(admin, id, { status: "CLOSED", confirm: true })).status).toBe(400); // no reason
    expect((await setCase(admin, id, { status: "CLOSED", confirm: false, details: { closed: { reason: "Settled in full" } } })).status).toBe(400);
    expect((await setCase(agentA, id, { status: "CLOSED", confirm: true, details: { closed: { reason: "Settled in full" } } })).status).toBe(403);
    expect((await setCase(admin, id, { status: "CLOSED", confirm: true, remarks: "Final", details: { closed: { reason: "Settled in full" } } })).status).toBe(200);
    const c = await caseOf(id);
    expect(c.status).toBe("CLOSED");
    expect(c.details.closed).toMatchObject({ reason: "Settled in full", confirmedByName: "Test Admin" });
    expect(c.details.partClosed).toBeTruthy(); // earlier details are preserved as a record
    expect(c.allowedNext).toEqual([]);
  });
  it("CLOSED is terminal", async () => {
    for (const s of ["ACTIVE", "FRESH", "RELOAN"]) expect((await setCase(admin, id, { status: s, details: { reloan: reloc } })).status).toBe(409);
  });
  it("history is complete and newest first", async () => {
    const c = await caseOf(id);
    expect(c.history.map((h: { from: string; to: string }) => `${h.from}>${h.to}`)).toEqual([
      "PART_CLOSED>CLOSED", "ACTIVE>PART_CLOSED", "RELOAN>ACTIVE", "ACTIVE>RELOAN", "FRESH>ACTIVE",
    ]);
    const times = c.history.map((h: { at: string }) => h.at);
    expect([...times].sort().reverse()).toEqual(times);
  });
  it("the activity history of the inquiry also records case changes", async () => {
    const h = (await admin.get(`/api/inquiries/${id}`)).data.history;
    expect(h.some((x: { type: string }) => x.type === "case")).toBe(true);
  });
});

describe("case transition rules", () => {
  it("FRESH cannot jump to PART_CLOSED or RELOAN (409)", async () => {
    const id = await mk(agentA, "rules");
    expect((await setCase(admin, id, { status: "PART_CLOSED", details: { partClosed: pc } })).status).toBe(409);
    expect((await setCase(admin, id, { status: "RELOAN", details: { reloan: reloc } })).status).toBe(409);
    expect((await caseOf(id)).status).toBe("FRESH");
  });
  it("an unknown status is a validation error", async () => {
    const id = await mk(agentA, "unk");
    expect((await setCase(admin, id, { status: "PART_PAID" })).status).toBe(400); // PART_PAID is an EMI status, not a case status
  });
  it("FRESH → CLOSED directly needs the same confirmation", async () => {
    const id = await mk(agentA, "fc");
    expect((await setCase(admin, id, { status: "CLOSED", details: { closed: { reason: "Customer not interested" } } })).status).toBe(400);
    expect((await setCase(admin, id, { status: "CLOSED", confirm: true, details: { closed: { reason: "Customer not interested" } } })).status).toBe(200);
  });
  it("a rejected inquiry cannot change case status until reopened", async () => {
    const id = await mk(agentA, "rej");
    expect((await admin.post(`/api/inquiries/${id}/reject`, { reason: "Duplicate inquiry" })).status).toBe(200);
    expect((await setCase(admin, id, { status: "ACTIVE" })).status).toBe(409);
    expect((await admin.post(`/api/inquiries/${id}/reopen`, { reason: "Rejected by mistake" })).status).toBe(200);
    expect((await setCase(admin, id, { status: "ACTIVE" })).status).toBe(200);
  });
  it("an archived inquiry cannot change case status", async () => {
    const id = await mk(agentA, "arch");
    expect((await admin.post(`/api/inquiries/${id}/archive`)).status).toBe(200);
    expect((await setCase(admin, id, { status: "ACTIVE" })).status).toBe(409);
  });
});

describe("case permissions and scope", () => {
  let id = "";
  beforeAll(async () => { id = await mk(agentA, "perm"); });
  it("anonymous callers get 401 on every case endpoint", async () => {
    const anon = new Client();
    expect((await anon.get(`/api/inquiries/${id}/case`)).status).toBe(401);
    expect((await anon.post(`/api/inquiries/${id}/case`, { status: "ACTIVE" })).status).toBe(401);
  });
  it("without cases.view an agent cannot read; without cases.update_status cannot write", async () => {
    expect((await agentC.get(`/api/inquiries/${id}/case`)).status).toBe(403);
    expect((await agentC.post(`/api/inquiries/${id}/case`, { status: "ACTIVE" })).status).toBe(403);
  });
  it("an agent cannot see or change another agent's case (404)", async () => {
    expect((await agentB.get(`/api/inquiries/${id}/case`)).status).toBe(404);
    expect((await setCase(agentB, id, { status: "ACTIVE" })).status).toBe(404);
    expect((await caseOf(id)).status).toBe("FRESH");
  });
  it("the fake id returns 404 for an authorised user", async () => {
    expect((await admin.get("/api/inquiries/does-not-exist/case")).status).toBe(404);
  });
  it("the case endpoints are not reachable with a forged cookie", async () => {
    const r = await fetch(`${BASE}/api/inquiries/${id}/case`, { headers: { cookie: "__crm_session=" + "a".repeat(40) } });
    expect(r.status).toBe(401);
  });
});

describe("inquiry list: case status and agent filters", () => {
  it("filters by case status (legacy/missing = FRESH) and by agent", async () => {
    const id1 = await mk(agentA, "f1");
    const id2 = await mk(agentA, "f2");
    await setCase(admin, id2, { status: "ACTIVE" });
    const fresh = (await admin.get(`/api/inquiries?caseStatus=FRESH&agentId=${aUid}&limit=100`)).data;
    expect(fresh.items.map((i: { id: string }) => i.id)).toContain(id1);
    expect(fresh.items.map((i: { id: string }) => i.id)).not.toContain(id2);
    expect(fresh.items.every((i: { assignedAgentId: string }) => i.assignedAgentId === aUid)).toBe(true);
    const active = (await admin.get(`/api/inquiries?caseStatus=ACTIVE&agentId=${aUid}&limit=100`)).data;
    expect(active.items.map((i: { id: string }) => i.id)).toContain(id2);
    expect(active.items[0].caseStatus).toBe("ACTIVE");
    expect((await admin.get("/api/inquiries?caseStatus=BOGUS")).status).toBe(400);
  });
  it("an agent's filtered list is still scoped to their own inquiries", async () => {
    const r = (await agentB.get("/api/inquiries?caseStatus=ACTIVE&limit=100")).data;
    expect(r.items.every((i: { assignedAgentId: string }) => i.assignedAgentId !== aUid)).toBe(true);
  });
});
