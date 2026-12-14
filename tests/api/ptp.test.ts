/** Promise to Pay: creation, supersede, follow-up, KEPT / MISSED, permissions. Emulator only (one test edits a date directly in Firestore). */
import { beforeAll, describe, expect, it } from "vitest";
import { ADMIN, Client, uniq } from "./helpers";
import { payAndVerify } from "./pay-helpers";
import { db } from "../../src/lib/firebase/admin";

const sfx = uniq();
const admin = new Client();
const agent = new Client(); // ptp.view + ptp.manage + collections.view + record_payment
const viewer = new Client(); // ptp.view only
const other = new Client();
const anon = new Client();
const today = new Date().toISOString().slice(0, 10);
const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
let inquiryId = "";
let emis: string[] = [];
let agentUid = "";
let n = 0;
const emiOf = async (id: string) => (await admin.get(`/api/emis?inquiryId=${inquiryId}`)).data.items.find((x: { id: string }) => x.id === id);
const mk = async (name: string, permissions: string[]) => {
  const email = `${name.toLowerCase().replace(/\s/g, "")}_${sfx}@test.com`;
  const r = await admin.post("/api/agents", { name, email, password: "AgentPass123", permissions });
  expect(r.status).toBe(200);
  return { email, uid: r.data.uid as string };
};
const ptp = (emiId: string, over: Record<string, unknown> = {}) => agent.post("/api/ptp", { emiId, ptpDate: day(3), promisedAmount: "1000", remarks: "will pay", ...over });

beforeAll(async () => {
  expect((await admin.login(ADMIN.email, ADMIN.password)).status).toBe(200);
  const a = await mk("Ptp Agent", ["inquiry.view", "inquiry.create", "collections.view", "collections.record_payment", "ptp.view", "ptp.manage", "payments.view"]);
  agentUid = a.uid;
  const v = await mk("Ptp Viewer", ["collections.view", "ptp.view"]);
  const o = await mk("Ptp Other", ["collections.view", "ptp.view", "ptp.manage"]);
  await agent.login(a.email, "AgentPass123");
  await viewer.login(v.email, "AgentPass123");
  await other.login(o.email, "AgentPass123");
  const inq = await agent.post("/api/inquiries", { customer: { name: `Ptp Cust ${sfx}`, email: `ptp_${sfx}@mail.com`, phone: "9876500456", address: "7 Promise Lane, Pune", residenceType: "Owned" } });
  expect(inq.status).toBe(200);
  inquiryId = inq.data.id;
  const e = await admin.post("/api/emis", { inquiryId, dueDate: day(-10), amount: "5000", count: 5 });
  emis = e.data.ids;
});

describe("creating a promise", () => {
  it("records a PTP; the EMI becomes NEW_PTP and the balance does not change", async () => {
    const r = await ptp(emis[0]);
    expect(r.status).toBe(200);
    const e = await emiOf(emis[0]);
    expect(e).toMatchObject({ collectionStatus: "NEW_PTP", ptpActive: true, paidMinor: 0, outstandingMinor: 500000, open: true });
    expect(e.activePtp).toMatchObject({ date: day(3), amountMinor: 100000 });
    expect(e.overdue).toBe(true); // still overdue by date, but status reflects the promise
    const list = await agent.get(`/api/ptp?inquiryId=${inquiryId}`);
    expect(list.data.items[0]).toMatchObject({
      emiId: emis[0], customerName: `Ptp Cust ${sfx}`, ptpDate: day(3), promisedAmountMinor: 100000, status: "PENDING", effectiveStatus: "PENDING",
      recordedByName: "Ptp Agent", remarks: "will pay", installmentNo: 1,
    });
    expect(list.data.items[0].createdAt).toBeTruthy();
    expect(((await admin.get(`/api/emis?inquiryId=${inquiryId}&status=new_ptp`)).data.items as { id: string }[]).map((x) => x.id)).toContain(emis[0]);
  });
  it("validates date, amount and the EMI", async () => {
    expect((await ptp(emis[1], { ptpDate: day(-1) })).status).toBe(400);
    expect((await ptp(emis[1], { ptpDate: "2026-02-30" })).status).toBe(400);
    expect((await ptp(emis[1], { promisedAmount: "5000.01" })).status).toBe(400);
    expect((await ptp(emis[1], { promisedAmount: "0" })).status).toBe(400);
    expect((await ptp("nope")).status).toBe(404);
    expect((await ptp(emis[1], { ptpDate: today })).status).toBe(200); // today is allowed
  });
  it("a new promise supersedes the previous one: one PENDING per EMI, history kept", async () => {
    const first = (await agent.get(`/api/ptp?emiId=${emis[2]}`)).data.items.length;
    expect(first).toBe(0);
    const a = await ptp(emis[2], { ptpDate: day(2) });
    const b = await ptp(emis[2], { ptpDate: day(5), promisedAmount: "2500" });
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    const items = (await agent.get(`/api/ptp?emiId=${emis[2]}`)).data.items as { id: string; status: string }[];
    expect(items.length).toBe(2);
    expect(items.find((x) => x.id === a.data.id)!.status).toBe("CANCELLED");
    expect(items.find((x) => x.id === b.data.id)!.status).toBe("PENDING");
    expect((await emiOf(emis[2])).activePtp).toMatchObject({ id: b.data.id, date: day(5) });
  });
  it("cannot promise on a fully paid EMI", async () => {
    await payAndVerify(agent, admin, { emiId: emis[4], amount: "5000", collectedDate: today, platform: "UPI", paymentMode: "UPI", transactionId: `PT${sfx}${++n}` });
    expect((await ptp(emis[4])).status).toBe(409);
  });
});

describe("follow-up, cancel", () => {
  it("follow-up updates the status text and history without touching amounts", async () => {
    const id = (await agent.get(`/api/ptp?emiId=${emis[0]}`)).data.items[0].id;
    expect((await agent.patch(`/api/ptp/${id}`, { action: "follow_up" })).status).toBe(400); // nothing to record
    expect((await agent.patch(`/api/ptp/${id}`, { action: "follow_up", followUpStatus: "Customer confirmed on call", remarks: "Will pay Friday" })).status).toBe(200);
    const row = (await agent.get(`/api/ptp?emiId=${emis[0]}`)).data.items[0];
    expect(row.followUpStatus).toBe("Customer confirmed on call");
    expect(row.history.length).toBeGreaterThanOrEqual(2);
    expect((await emiOf(emis[0])).paidMinor).toBe(0);
  });
  it("cancel reverts the EMI to its normal status", async () => {
    const id = (await agent.get(`/api/ptp?emiId=${emis[1]}`)).data.items[0].id;
    expect((await agent.patch(`/api/ptp/${id}`, { action: "cancel", remarks: "customer withdrew" })).status).toBe(200);
    expect((await emiOf(emis[1])).collectionStatus).toBe("UPCOMING");
    expect((await agent.patch(`/api/ptp/${id}`, { action: "cancel" })).status).toBe(409);
    expect(((await agent.get("/api/ptp?status=CANCELLED")).data.items as { id: string }[]).some((x) => x.id === id)).toBe(true);
  });
});

describe("KEPT and MISSED", () => {
  it("a partial verified payment leaves the promise pending; full payment marks it KEPT", async () => {
    const r = await ptp(emis[3], { promisedAmount: "5000" });
    expect(r.status).toBe(200);
    const pay = (amount: string) => payAndVerify(agent, admin, { emiId: emis[3], amount, collectedDate: today, platform: "UPI", paymentMode: "UPI", transactionId: `PT${sfx}${++n}` });
    await pay("2000");
    let row = (await agent.get(`/api/ptp?emiId=${emis[3]}`)).data.items[0];
    expect(row.status).toBe("PENDING");
    expect((await emiOf(emis[3])).collectionStatus).toBe("NEW_PTP"); // promise still open; balance reduced by the verified part
    await pay("3000");
    row = (await agent.get(`/api/ptp?emiId=${emis[3]}`)).data.items[0];
    expect(row.status).toBe("KEPT");
    expect(row.resolvedAt).toBeTruthy();
    const e = await emiOf(emis[3]);
    expect(e).toMatchObject({ collectionStatus: "PAID", open: false });
    expect(e.activePtp ?? null).toBeNull();
  });
  it("a pending payment (not yet verified) does not keep or reduce anything", async () => {
    const r = await ptp(emis[1], { promisedAmount: "100" });
    const rec = await agent.post("/api/collections", { emiId: emis[1], amount: "100", collectedDate: today, platform: "UPI", paymentMode: "UPI", transactionId: `PT${sfx}${++n}` });
    expect(rec.status).toBe(200);
    const row = (await agent.get(`/api/ptp?emiId=${emis[1]}`)).data.items.find((x: { id: string }) => x.id === r.data.id);
    expect(row.status).toBe("PENDING");
    expect((await emiOf(emis[1])).paidMinor).toBe(0);
  });
  it("a promise whose date passed with the EMI unpaid reads as MISSED and is persisted by the sweep (with a notification)", async () => {
    const r = await ptp(emis[2], { ptpDate: day(1) });
    expect(r.status).toBe(200);
    // time travel: move the promise (and the EMI's denormalised copy) to yesterday, directly in the emulator
    await db().collection("promisesToPay").doc(r.data.id).update({ ptpDate: day(-1) });
    await db().collection("emiRecords").doc(emis[2]).update({ "activePtp.date": day(-1) });
    const read = (await agent.get(`/api/ptp?status=MISSED&inquiryId=${inquiryId}`)).data.items as { id: string; status: string; effectiveStatus: string }[];
    const row = read.find((x) => x.id === r.data.id)!;
    expect(row.effectiveStatus).toBe("MISSED");
    expect(row.status).toBe("PENDING"); // not persisted yet
    const e = await emiOf(emis[2]);
    expect(e).toMatchObject({ ptpMissed: true, ptpActive: false, collectionStatus: "UPCOMING" }); // not due yet: the EMI is not marked paid, the missed promise is flagged and it no longer reads NEW_PTP
    const cron = await fetch(`${process.env.API_BASE ?? "http://localhost:3000"}/api/cron/notifications`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET ?? "test-cron-secret"}` } });
    expect(cron.status).toBe(200);
    expect((await cron.json()).missedPtps).toBeGreaterThanOrEqual(1);
    const saved = (await db().collection("promisesToPay").doc(r.data.id).get()).data()!;
    expect(saved.status).toBe("MISSED");
    expect((await emiOf(emis[2])).activePtp ?? null).toBeNull();
    const notes = (await agent.get("/api/notifications")).data.items as { kind: string; title: string }[];
    expect(notes.some((x) => x.kind === "ptp_missed" && x.title.includes(`Ptp Cust ${sfx}`))).toBe(true);
    // idempotent
    const again = await (await fetch(`${process.env.API_BASE ?? "http://localhost:3000"}/api/cron/notifications`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET ?? "test-cron-secret"}` } })).json();
    expect(again.missedPtps).toBe(0);
  });
});

describe("permissions and scope", () => {
  it("anonymous callers get 401", async () => {
    expect((await anon.get("/api/ptp")).status).toBe(401);
    expect((await anon.post("/api/ptp", {})).status).toBe(401);
    expect((await anon.patch("/api/ptp/x", { action: "cancel" })).status).toBe(401);
  });
  it("ptp.view alone can list but not create or change", async () => {
    expect((await viewer.get("/api/ptp")).status).toBe(200);
    expect((await viewer.post("/api/ptp", { emiId: emis[1], ptpDate: day(2), promisedAmount: "10" })).status).toBe(403);
    expect((await viewer.patch("/api/ptp/x", { action: "cancel" })).status).toBe(403);
  });
  it("agents only see and act on promises for their own EMIs", async () => {
    expect((await other.get("/api/ptp")).data.items.length).toBe(0);
    expect((await other.post("/api/ptp", { emiId: emis[1], ptpDate: day(2), promisedAmount: "10" })).status).toBe(404);
    const id = (await agent.get("/api/ptp")).data.items[0].id;
    expect((await other.patch(`/api/ptp/${id}`, { action: "follow_up", followUpStatus: "x" })).status).toBe(404);
    expect((await admin.get(`/api/ptp?agentId=${agentUid}`)).data.items.length).toBeGreaterThan(0);
  });
  it("rejects malformed filters", async () => {
    expect((await agent.get("/api/ptp?status=BOGUS")).status).toBe(400);
  });
});
