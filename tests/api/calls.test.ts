/** Collection call management: configurable status/feedback, append-only log, follow-ups, scoping and authorization. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADMIN, Client, uniq } from "./helpers";
import { addDays, todayStr } from "@/lib/dates";

const admin = new Client();
const agentA = new Client();
const agentB = new Client();
const noPerm = new Client();
const viewOnly = new Client();
const anon = new Client();
const sfx = uniq();
let uidA = "", uidB = "";
let inqA = "", inqB = "";
let savedSettings: Record<string, unknown> | null = null;
/** Business-timezone calendar day (the server compares follow-up dates in the configured timezone, Asia/Kolkata by default). */
const day = (n: number) => addDays(todayStr(), n);
const at = (n: number) => new Date(Date.now() + n * 86400000).toISOString();
const customer = (n: string) => ({ name: `Call ${n} ${sfx}`, email: `call_${n}_${sfx}@mail.com`, phone: "9000033333", address: "9 Market Street, Delhi", pan: "CALLS1234C", residenceType: "Rented" as const, officeAddress: "Sector 5, Noida", salaryDate: 7 });

async function mkInquiry(c: Client, n: string) {
  const variants: Record<string, unknown>[] = [
    { customer: customer(n), remarks: "call test" },
    { customer: customer(n), remarks: "call test", loanRequirement: "500000", monthlySalary: "50000" },
    { customer: { ...customer(n), loanRequirement: "500000", monthlySalary: "50000" }, remarks: "call test" },
  ];
  for (const v of variants) {
    const r = await c.post("/api/inquiries", v);
    if (r.status === 200) return r.data.id as string;
  }
  throw new Error("could not create inquiry");
}
const mkAgent = async (key: string, permissions: string[]) => {
  const r = await admin.post("/api/agents", { name: `Call Agent ${key} ${sfx}`, email: `call_${key}_${sfx}@test.com`, password: "AgentPass123", permissions });
  expect(r.status).toBe(200);
  return r.data.uid as string;
};
const body = (inquiryId: string, o: object = {}) => ({ inquiryId, callStatus: "Connected", feedback: "Customer promised payment", remarks: "spoke", ...o });
const ids = (r: { data: { items: { id: string }[] } }) => r.data.items.map((i) => i.id);

beforeAll(async () => {
  expect((await admin.login(ADMIN.email, ADMIN.password)).status).toBe(200);
  const base = ["inquiry.view", "inquiry.create"];
  uidA = await mkAgent("a", [...base, "calls.view", "calls.manage"]);
  uidB = await mkAgent("b", [...base, "calls.view", "calls.manage"]);
  await mkAgent("c", ["inquiry.view"]);
  await mkAgent("v", [...base, "calls.view"]);
  expect((await agentA.login(`call_a_${sfx}@test.com`, "AgentPass123")).status).toBe(200);
  expect((await agentB.login(`call_b_${sfx}@test.com`, "AgentPass123")).status).toBe(200);
  expect((await noPerm.login(`call_c_${sfx}@test.com`, "AgentPass123")).status).toBe(200);
  expect((await viewOnly.login(`call_v_${sfx}@test.com`, "AgentPass123")).status).toBe(200);
  inqA = await mkInquiry(agentA, "a");
  inqB = await mkInquiry(agentB, "b");
  savedSettings = (await admin.get("/api/settings")).data;
});

afterAll(async () => {
  if (savedSettings) await admin.req("PUT", "/api/settings", savedSettings); // undo the configurable-list test
});

describe("authentication and permissions on every endpoint", () => {
  it("anonymous callers get 401", async () => {
    for (const r of await Promise.all([
      anon.get("/api/calls"), anon.post("/api/calls", {}), anon.get("/api/calls/x"), anon.patch("/api/calls/x", {}), anon.post("/api/calls/x/complete-follow-up", {}),
    ])) expect(r.status).toBe(401);
  });
  it("agents without call permissions get 403; view-only cannot log or edit", async () => {
    const c = (await agentA.post("/api/calls", body(inqA))).data.id as string;
    for (const r of await Promise.all([
      noPerm.get("/api/calls"), noPerm.post("/api/calls", body(inqA)), noPerm.get(`/api/calls/${c}`), noPerm.patch(`/api/calls/${c}`, { remarks: "x" }), noPerm.post(`/api/calls/${c}/complete-follow-up`, { callStatus: "Connected" }),
      viewOnly.post("/api/calls", body(inqA)), viewOnly.patch(`/api/calls/${c}`, { remarks: "x" }), viewOnly.post(`/api/calls/${c}/complete-follow-up`, { callStatus: "Connected" }),
    ])) expect(r.status).toBe(403);
    expect((await viewOnly.get("/api/calls")).status).toBe(200);
  });
  it("there is no delete endpoint (append-only)", async () => {
    const c = (await agentA.post("/api/calls", body(inqA))).data.id as string;
    expect([404, 405]).toContain((await admin.del(`/api/calls/${c}`)).status);
  });
});

describe("logging a call", () => {
  it("stores customer, loan/inquiry number, agent, status, feedback, follow-up and remarks", async () => {
    const r = await agentA.post("/api/calls", body(inqA, { followUpDate: day(2), callAt: at(-0.01) }));
    expect(r.status).toBe(200);
    const c = (await agentA.get(`/api/calls/${r.data.id}`)).data;
    expect(c).toMatchObject({ inquiryId: inqA, callStatus: "Connected", feedback: "Customer promised payment", followUpDate: day(2), remarks: "spoke", assignedAgentId: uidA, createdBy: uidA });
    expect(c.customerName).toContain("Call a");
    expect(c.loanNo).toMatch(/^(INQ|LN)-/);
    expect(c.assignedAgentName).toContain("Call Agent a");
    expect(c.callAt).toBeTruthy();
  });
  it("status and feedback must come from the configured lists", async () => {
    expect((await agentA.post("/api/calls", body(inqA, { callStatus: "Made up status" }))).status).toBe(400);
    expect((await agentA.post("/api/calls", body(inqA, { feedback: "Made up feedback" }))).status).toBe(400);
    expect((await agentA.post("/api/calls", body(inqA, { callStatus: "" }))).status).toBe(400);
    expect((await agentA.post("/api/calls", { inquiryId: inqA })).status).toBe(400);
    expect((await agentA.post("/api/calls", body(inqA, { feedback: "" }))).status).toBe(200); // feedback is optional
  });
  it("the lists are configurable in Settings", async () => {
    const s = (await admin.get("/api/settings")).data;
    const custom = `Promised callback ${sfx}`;
    expect((await agentA.post("/api/calls", body(inqA, { callStatus: custom }))).status).toBe(400);
    expect((await admin.req("PUT", "/api/settings", { ...s, callStatuses: [...s.callStatuses, custom] })).status).toBe(200);
    expect((await agentA.post("/api/calls", body(inqA, { callStatus: custom }))).status).toBe(200);
    expect((await admin.req("PUT", "/api/settings", { ...s, callStatuses: s.callStatuses })).status).toBe(200);
    expect((await agentA.post("/api/calls", body(inqA, { callStatus: custom }))).status).toBe(400);
  });
  it("validates dates", async () => {
    expect((await agentA.post("/api/calls", body(inqA, { followUpDate: day(-3) }))).status).toBe(400); // before the call date
    expect((await agentA.post("/api/calls", body(inqA, { followUpDate: "31/12/2030" }))).status).toBe(400);
    expect((await agentA.post("/api/calls", body(inqA, { callAt: at(2) }))).status).toBe(400); // future call
    expect((await agentA.post("/api/calls", body(inqA, { callAt: "yesterday" }))).status).toBe(400);
    expect((await agentA.post("/api/calls", body(inqA, { callAt: at(-3), followUpDate: day(-2) }))).status).toBe(200); // follow-up after a back-dated call is fine
  });
  it("agents can only log calls on their own inquiries; admin can log on any", async () => {
    expect((await agentB.post("/api/calls", body(inqA))).status).toBe(404);
    expect((await agentA.post("/api/calls", body(inqB))).status).toBe(404);
    expect((await agentA.post("/api/calls", body("missing"))).status).toBe(404);
    const r = await admin.post("/api/calls", body(inqB));
    expect(r.status).toBe(200);
    expect((await admin.get(`/api/calls/${r.data.id}`)).data.assignedAgentId).toBe(uidB); // the inquiry's agent, not the admin
  });
});

describe("history and scoping", () => {
  it("agents see only calls on their inquiries; admin sees all; filters work", async () => {
    const ca = (await agentA.post("/api/calls", body(inqA, { callStatus: "Busy", feedback: "" }))).data.id;
    const cb = (await agentB.post("/api/calls", body(inqB, { callStatus: "Busy", feedback: "" }))).data.id;
    const a = await agentA.get("/api/calls?limit=500");
    expect(ids(a)).toContain(ca);
    expect(ids(a)).not.toContain(cb);
    expect(a.data.meta).toMatchObject({ limit: 500, offset: 0, incomplete: false });
    expect(ids(await agentA.get(`/api/calls?agentId=${uidB}&limit=500`))).not.toContain(cb); // cannot widen scope
    const all = await admin.get("/api/calls?limit=500");
    expect(ids(all)).toEqual(expect.arrayContaining([ca, cb]));
    expect(ids(await admin.get(`/api/calls?agentId=${uidB}&limit=500`))).toContain(cb);
    expect(ids(await admin.get(`/api/calls?agentId=${uidB}&limit=500`))).not.toContain(ca);
    expect((await admin.get(`/api/calls?inquiryId=${inqA}&limit=500`)).data.items.every((c: { inquiryId: string }) => c.inquiryId === inqA)).toBe(true);
    expect((await admin.get("/api/calls?status=Busy&limit=500")).data.items.every((c: { callStatus: string }) => c.callStatus === "Busy")).toBe(true);
    expect(ids(await admin.get("/api/calls?from=2999-01-01"))).toHaveLength(0);
    expect(ids(await agentA.get("/api/calls?mine=1&limit=500"))).toContain(ca);
    expect(ids(await admin.get("/api/calls?mine=1&limit=500"))).not.toContain(ca);
    expect((await admin.get("/api/calls?from=bad")).status).toBe(400);
    expect((await admin.get("/api/calls?followUp=sometimes")).status).toBe(400);
    expect((await agentB.get(`/api/calls/${ca}`)).status).toBe(404);
    expect((await agentA.get(`/api/calls/${ca}`)).status).toBe(200);
  });
});

describe("follow-ups (append-only)", () => {
  it("due / overdue / upcoming filters classify open follow-ups", async () => {
    const mk = async (n: string, followUp: number) => {
      const inq = await mkInquiry(agentA, n);
      const r = await agentA.post("/api/calls", body(inq, { callAt: at(-4), followUpDate: day(followUp), callStatus: "Callback requested", feedback: "" }));
      expect(r.status).toBe(200);
      return r.data.id as string;
    };
    const overdue = await mk("fo", -1), due = await mk("fd", 0), upcoming = await mk("fu", 3);
    const q = async (f: string) => ids(await agentA.get(`/api/calls?followUp=${f}&limit=500`));
    const o = await q("overdue"), d = await q("due"), u = await q("upcoming"), both = await q("due_or_overdue");
    expect(o).toContain(overdue); expect(o).not.toContain(due); expect(o).not.toContain(upcoming);
    expect(d).toContain(due); expect(d).not.toContain(overdue);
    expect(u).toContain(upcoming); expect(u).not.toContain(due);
    expect(both).toEqual(expect.arrayContaining([overdue, due]));
    expect(both).not.toContain(upcoming);
    const row = (await agentA.get(`/api/calls/${overdue}`)).data;
    expect(row.followUpDate).toBe(day(-1));
  });
  it("completing a follow-up appends a new call and closes it; the original is untouched", async () => {
    const inq = await mkInquiry(agentA, "fc");
    const first = (await agentA.post("/api/calls", body(inq, { callAt: at(-3), followUpDate: day(-1), callStatus: "Not answered", feedback: "" }))).data.id as string;
    const before = (await agentA.get(`/api/calls?inquiryId=${inq}&limit=50`)).data.items;
    expect(before).toHaveLength(1);
    expect(before[0]).toMatchObject({ id: first, followUpOpen: true, followUpState: "overdue" });
    expect(ids(await agentA.get("/api/calls?followUp=overdue&limit=500"))).toContain(first);

    const done = await agentA.post(`/api/calls/${first}/complete-follow-up`, { callStatus: "Connected", feedback: "Customer promised payment", remarks: "will pay Friday" });
    expect(done.status).toBe(200);
    const after = (await agentA.get(`/api/calls?inquiryId=${inq}&limit=50`)).data.items;
    expect(after).toHaveLength(2);
    const orig = after.find((c: { id: string }) => c.id === first);
    const fresh = after.find((c: { id: string }) => c.id === done.data.id);
    expect(orig).toMatchObject({ callStatus: "Not answered", remarks: "spoke", followUpDate: day(-1), followUpOpen: false });
    expect(fresh).toMatchObject({ callStatus: "Connected", followUpOf: first, followUpOpen: false });
    expect(ids(await agentA.get("/api/calls?followUp=overdue&limit=500"))).not.toContain(first);
    expect((await agentA.post(`/api/calls/${done.data.id}/complete-follow-up`, { callStatus: "Connected" })).status).toBe(400); // no follow-up on that call
    expect((await agentB.post(`/api/calls/${first}/complete-follow-up`, { callStatus: "Connected" })).status).toBe(404);
    expect((await agentA.post(`/api/calls/${first}/complete-follow-up`, { callStatus: "Nonsense" })).status).toBe(400);
  });
  it("any newer call on the same customer also closes an older follow-up", async () => {
    const inq = await mkInquiry(agentA, "fn");
    const first = (await agentA.post("/api/calls", body(inq, { callAt: at(-3), followUpDate: day(-1), callStatus: "Busy", feedback: "" }))).data.id as string;
    expect(ids(await agentA.get("/api/calls?followUp=overdue&limit=500"))).toContain(first);
    expect((await agentA.post("/api/calls", body(inq, { callStatus: "Connected" }))).status).toBe(200);
    expect(ids(await agentA.get("/api/calls?followUp=overdue&limit=500"))).not.toContain(first);
  });
});

describe("editing is restricted", () => {
  it("only follow-up date and remarks can change; status and feedback are history", async () => {
    const id = (await agentA.post("/api/calls", body(inqA, { callStatus: "Switched off", feedback: "Customer did not answer" }))).data.id as string;
    expect((await agentA.patch(`/api/calls/${id}`, { followUpDate: day(5), remarks: "updated note" })).status).toBe(200);
    let c = (await agentA.get(`/api/calls/${id}`)).data;
    expect(c).toMatchObject({ followUpDate: day(5), remarks: "updated note", callStatus: "Switched off", feedback: "Customer did not answer" });
    expect((await agentA.patch(`/api/calls/${id}`, { callStatus: "Connected" })).status).toBe(400); // nothing editable supplied
    expect((await agentA.patch(`/api/calls/${id}`, { remarks: "kept", callStatus: "Connected", feedback: "x" })).status).toBe(200);
    c = (await agentA.get(`/api/calls/${id}`)).data;
    expect(c).toMatchObject({ callStatus: "Switched off", feedback: "Customer did not answer", remarks: "kept" });
    expect((await agentA.patch(`/api/calls/${id}`, { followUpDate: day(-30) })).status).toBe(400);
    expect((await agentA.patch(`/api/calls/${id}`, { followUpDate: null })).status).toBe(200);
    expect((await agentB.patch(`/api/calls/${id}`, { remarks: "hijack" })).status).toBe(404);
    expect((await admin.patch(`/api/calls/${id}`, { remarks: "admin edit" })).status).toBe(200);
    expect((await agentA.patch("/api/calls/missing", { remarks: "x" })).status).toBe(404);
  });
});
