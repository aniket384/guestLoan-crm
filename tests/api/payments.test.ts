/** Payment verification, part payments, derived collection statuses and payment proof. Emulator only. */
import { beforeAll, describe, expect, it } from "vitest";
import { ADMIN, Client, pdfBytes, uniq } from "./helpers";
import { payAndVerify } from "./pay-helpers";

const sfx = uniq();
const admin = new Client();
const agentA = new Client(); // records payments on its own EMIs, can view payments, cannot verify
const verifier = new Client(); // payments.verify but not assigned to the EMIs
const maker = new Client(); // records AND has payments.verify (maker-checker check)
const other = new Client(); // unrelated agent
const anon = new Client();
const today = new Date().toISOString().slice(0, 10);
const past = new Date(Date.now() - 10 * 86400000).toISOString().slice(0, 10);
let inquiryId = "";
let emis: string[] = [];
let makerEmi = "";
let n = 0;
const txn = () => `P${sfx}${++n}`;
const body = (emiId: string, amount: string, extra: Record<string, unknown> = {}) => ({ emiId, amount, collectedDate: today, platform: "UPI", paymentMode: "UPI", transactionId: txn(), ...extra });
const emiOf = async (id: string) => (await admin.get(`/api/emis?inquiryId=${inquiryId}`)).data.items.find((x: { id: string }) => x.id === id);
const mkAgent = async (name: string, permissions: string[]) => {
  const email = `${name.toLowerCase().replace(/\s/g, "")}_${sfx}@test.com`;
  const r = await admin.post("/api/agents", { name, email, password: "AgentPass123", permissions });
  expect(r.status).toBe(200);
  return { email, uid: r.data.uid as string };
};

beforeAll(async () => {
  expect((await admin.login(ADMIN.email, ADMIN.password)).status).toBe(200);
  const a = await mkAgent("Pay Agent", ["inquiry.view", "inquiry.create", "collections.view", "collections.record_payment", "payments.view"]);
  const v = await mkAgent("Pay Verifier", ["collections.view", "payments.view", "payments.verify"]);
  const m = await mkAgent("Pay Maker", ["inquiry.view", "inquiry.create", "collections.view", "collections.record_payment", "payments.view", "payments.verify"]);
  const o = await mkAgent("Pay Other", ["collections.view", "collections.record_payment", "payments.view"]);
  await agentA.login(a.email, "AgentPass123");
  await verifier.login(v.email, "AgentPass123");
  await maker.login(m.email, "AgentPass123");
  await other.login(o.email, "AgentPass123");
  const cust = (k: string) => ({ name: `Pay ${k} ${sfx}`, email: `pay_${k}_${sfx}@mail.com`, phone: "9876500123", address: "1 Payment Road, Pune", residenceType: "Rented" });
  const inq = await agentA.post("/api/inquiries", { customer: cust("A") });
  expect(inq.status).toBe(200);
  inquiryId = inq.data.id;
  // 8 EMIs of 5000 (first overdue, the rest monthly after it)
  const e = await admin.post("/api/emis", { inquiryId, dueDate: past, amount: "5000", count: 8 });
  expect(e.status).toBe(200);
  emis = e.data.ids;
  const minq = await maker.post("/api/inquiries", { customer: cust("M") });
  const me = await admin.post("/api/emis", { inquiryId: minq.data.id, dueDate: past, amount: "1000" });
  makerEmi = me.data.ids[0];
});

describe("recording a payment never changes the balance by itself", () => {
  it("is PENDING_VERIFICATION; EMI paid amount unchanged; pending is shown separately", async () => {
    const r = await agentA.post("/api/collections", body(emis[0], "2000"));
    expect(r.status).toBe(200);
    expect(r.data.verificationStatus).toBe("PENDING_VERIFICATION");
    const e = await emiOf(emis[0]);
    expect(e.paidMinor).toBe(0);
    expect(e.outstandingMinor).toBe(500000);
    expect(e.pendingAmountMinor).toBe(200000);
    expect(e.availableMinor).toBe(300000);
    expect(e.collectionStatus).toBe("OVERDUE");
    const h = (await admin.get(`/api/emis/${emis[0]}`)).data.items;
    expect(h[0]).toMatchObject({ verificationStatus: "PENDING_VERIFICATION", amountMinor: 200000, enteredByName: "Pay Agent" });
  });
  it("admin-recorded payments also start pending", async () => {
    const r = await admin.post("/api/collections", body(emis[6], "100"));
    expect(r.data.verificationStatus).toBe("PENDING_VERIFICATION");
    expect((await emiOf(emis[6])).paidMinor).toBe(0);
  });
  it("there is no endpoint that marks an unpaid EMI paid", async () => {
    expect((await admin.patch(`/api/emis/${emis[7]}`, { paidMinor: 500000, open: false, paid: true })).status).toBe(200); // unknown fields ignored
    const e = await emiOf(emis[7]);
    expect(e.paidMinor).toBe(0);
    expect(e.open).toBe(true);
    expect(e.collectionStatus).not.toBe("PAID");
  });
});

describe("verification", () => {
  it("full payment: verify turns the EMI PAID and keeps the history", async () => {
    const r = await agentA.post("/api/collections", body(emis[1], "5000"));
    expect((await admin.post(`/api/payments/${r.data.id}/verify`)).status).toBe(200);
    const e = await emiOf(emis[1]);
    expect(e).toMatchObject({ paidMinor: 500000, open: false, collectionStatus: "PAID", pendingAmountMinor: 0 });
    const h = (await admin.get(`/api/emis/${emis[1]}`)).data.items;
    expect(h[0]).toMatchObject({ verificationStatus: "VERIFIED", verifiedByName: expect.any(String) });
    expect((await admin.post(`/api/payments/${r.data.id}/verify`)).status).toBe(409); // already verified
  });
  it("multiple part payments: PART_PAID until the last verified amount makes it PAID", async () => {
    const id = emis[2];
    await payAndVerify(agentA, admin, body(id, "2000"));
    let e = await emiOf(id);
    expect(e).toMatchObject({ paidMinor: 200000, outstandingMinor: 300000, collectionStatus: "PART_PAID", open: true });
    await payAndVerify(agentA, admin, body(id, "1000"));
    e = await emiOf(id);
    expect(e).toMatchObject({ paidMinor: 300000, outstandingMinor: 200000, collectionStatus: "PART_PAID" });
    await payAndVerify(agentA, admin, body(id, "2000"));
    e = await emiOf(id);
    expect(e).toMatchObject({ paidMinor: 500000, outstandingMinor: 0, collectionStatus: "PAID", open: false });
    const h = (await admin.get(`/api/emis/${id}`)).data.items;
    expect(h.length).toBe(3);
    expect(h.every((p: { verificationStatus: string }) => p.verificationStatus === "VERIFIED")).toBe(true);
    expect((await emiOf(id)).collectionStatus).toBe("PAID");
    expect(((await admin.get(`/api/emis?inquiryId=${inquiryId}&status=part_paid`)).data.items as { id: string }[]).some((x) => x.id === id)).toBe(false);
  });
  it("a part-paid overdue EMI still reports its overdue days", async () => {
    const id = emis[0]; // the only EMI of the series that is past due
    await payAndVerify(agentA, admin, body(id, "100"));
    const e = await emiOf(id);
    expect(e.collectionStatus).toBe("PART_PAID");
    expect(e.overdue).toBe(true);
    expect(e.overdueDays).toBeGreaterThanOrEqual(9);
    expect(((await admin.get(`/api/emis?inquiryId=${inquiryId}&status=part_paid`)).data.items as { id: string }[]).some((x) => x.id === id)).toBe(true);
  });
  it("unverified payments are excluded from every collected total", async () => {
    const before = (await admin.get(`/api/daily-collections?from=${today}&to=${today}`)).data;
    const dash0 = (await admin.get("/api/dashboard")).data;
    const t = txn();
    const r = await agentA.post("/api/collections", body(emis[4], "777", { transactionId: t }));
    const mid = (await admin.get(`/api/daily-collections?from=${today}&to=${today}`)).data;
    expect(mid.totalMinor).toBe(before.totalMinor);
    expect(mid.count).toBe(before.count);
    expect(mid.pendingVerificationMinor).toBe(before.pendingVerificationMinor + 77700);
    expect(mid.pendingVerificationCount).toBe(before.pendingVerificationCount + 1);
    expect(mid.transactions.some((x: { transactionId: string }) => x.transactionId === t)).toBe(false);
    expect(((await admin.get("/api/dashboard")).data.collectionsToday)).toBe(dash0.collectionsToday);
    const csv = (await admin.get(`/api/daily-collections/export?from=${today}&to=${today}`)).data as string;
    expect(csv).not.toContain(t);
    await admin.post(`/api/payments/${r.data.id}/verify`);
    const after = (await admin.get(`/api/daily-collections?from=${today}&to=${today}`)).data;
    expect(after.totalMinor).toBe(before.totalMinor + 77700);
    expect(after.count).toBe(before.count + 1);
    expect((await admin.get(`/api/daily-collections/export?from=${today}&to=${today}`)).data as string).toContain(t);
    expect((await admin.get("/api/dashboard")).data.collectionsToday).toBe(dash0.collectionsToday + 77700);
  });
});

describe("rejection", () => {
  it("requires a reason, is not counted, releases the pending amount and allows resubmission of the same transaction ID", async () => {
    const id = emis[4];
    const t = txn();
    const r = await agentA.post("/api/collections", body(id, "1000", { transactionId: t }));
    const pendingBefore = (await emiOf(id)).pendingAmountMinor;
    expect((await admin.post(`/api/payments/${r.data.id}/reject`, {})).status).toBe(400);
    expect((await admin.post(`/api/payments/${r.data.id}/reject`, { reason: "UTR not found in bank statement" })).status).toBe(200);
    const e = await emiOf(id);
    expect(e.pendingAmountMinor).toBe(pendingBefore - 100000);
    const hist = (await admin.get(`/api/emis/${id}`)).data.items.find((p: { id: string }) => p.id === r.data.id);
    expect(hist).toMatchObject({ verificationStatus: "REJECTED", rejectionReason: "UTR not found in bank statement" });
    expect((await admin.post(`/api/payments/${r.data.id}/verify`)).status).toBe(409);
    // the same UTR can be submitted again after rejection; the rejected record stays in history
    const again = await agentA.post("/api/collections", body(id, "1000", { transactionId: t }));
    expect(again.status).toBe(200);
    expect((await agentA.post("/api/collections", body(id, "10", { transactionId: t }))).status).toBe(409); // now it is pending
    const ids = (await admin.get(`/api/emis/${id}`)).data.items.map((p: { id: string }) => p.id);
    expect(ids).toContain(r.data.id);
    expect(ids).toContain(again.data.id);
  });
});

describe("reversal", () => {
  it("reverses a verified payment: balance returns, record kept, transaction ID stays blocked", async () => {
    const id = emis[5];
    const t = txn();
    const r = await payAndVerify(agentA, admin, body(id, "5000", { transactionId: t }));
    expect((await emiOf(id)).open).toBe(false);
    expect((await admin.post(`/api/payments/${r.data.id}/reverse`, {})).status).toBe(400);
    expect((await admin.post(`/api/payments/${r.data.id}/reverse`, { reason: "Cheque bounced" })).status).toBe(200);
    const e = await emiOf(id);
    expect(e).toMatchObject({ paidMinor: 0, open: true });
    const rec = (await admin.get(`/api/emis/${id}`)).data.items.find((p: { id: string }) => p.id === r.data.id);
    expect(rec).toMatchObject({ verificationStatus: "REVERSED", reversalReason: "Cheque bounced" });
    expect((await admin.post(`/api/payments/${r.data.id}/reverse`, { reason: "again" })).status).toBe(409);
    expect((await agentA.post("/api/collections", body(id, "10", { transactionId: t }))).status).toBe(409);
    expect(((await admin.get(`/api/payments?status=REVERSED`)).data.items as { id: string }[]).some((p) => p.id === r.data.id)).toBe(true);
  });
  it("only verified payments can be reversed", async () => {
    const r = await agentA.post("/api/collections", body(emis[7], "50"));
    expect((await admin.post(`/api/payments/${r.data.id}/reverse`, { reason: "nope nope" })).status).toBe(409);
  });
});

describe("duplicate and over-payment guards", () => {
  it("duplicate transaction IDs: one wins even when concurrent", async () => {
    const t = txn();
    const rs = await Promise.all(Array.from({ length: 4 }, () => agentA.post("/api/collections", body(emis[3], "10", { transactionId: t }))));
    expect(rs.filter((r) => r.status === 200).length).toBe(1);
    expect(rs.filter((r) => r.status === 409).length).toBe(3);
  });
  it("the same transaction ID on a different platform is a different transaction", async () => {
    const t = txn();
    expect((await agentA.post("/api/collections", body(emis[3], "10", { transactionId: t, platform: "GPay" }))).status).toBe(200);
    expect((await agentA.post("/api/collections", body(emis[3], "10", { transactionId: t, platform: "PhonePe" }))).status).toBe(200);
  });
  it("pending plus new amount cannot exceed the outstanding balance", async () => {
    const id = emis[6]; // 5000 with 100 pending from an earlier test
    const ok = await agentA.post("/api/collections", body(id, "4900"));
    expect(ok.status).toBe(200);
    const over = await agentA.post("/api/collections", body(id, "1"));
    expect(over.status).toBe(400);
    expect(JSON.stringify(over.data)).toMatch(/awaiting verification/);
  });
  it("paid EMIs accept no more payments", async () => {
    expect((await agentA.post("/api/collections", body(emis[1], "1"))).status).toBe(409);
  });
});

describe("permissions", () => {
  it("anonymous callers get 401 on every new payment endpoint", async () => {
    const id = "x";
    for (const [m, p] of [["GET", "/api/payments"], ["POST", `/api/payments/${id}/verify`], ["POST", `/api/payments/${id}/reject`], ["POST", `/api/payments/${id}/reverse`], ["GET", `/api/payments/${id}/proof`], ["POST", `/api/payments/${id}/proof`]] as const) {
      expect((await anon.req(m, p, m === "POST" ? {} : undefined)).status, `${m} ${p}`).toBe(401);
    }
  });
  it("agents without payments.verify / payments.reverse get 403", async () => {
    const r = await agentA.post("/api/collections", body(emis[4], "5"));
    expect((await agentA.post(`/api/payments/${r.data.id}/verify`)).status).toBe(403);
    expect((await agentA.post(`/api/payments/${r.data.id}/reject`, { reason: "no way" })).status).toBe(403);
    expect((await agentA.post(`/api/payments/${r.data.id}/reverse`, { reason: "no way" })).status).toBe(403);
    expect((await verifier.post(`/api/payments/${r.data.id}/reverse`, { reason: "no way" })).status).toBe(403);
    expect((await admin.get(`/api/emis`)).status).toBe(200);
  });
  it("listing needs payments.view; agents only see payments on their own EMIs", async () => {
    const agentNoView = new Client();
    const x = await mkAgent("Pay NoView", ["collections.view", "collections.record_payment"]);
    await agentNoView.login(x.email, "AgentPass123");
    expect((await agentNoView.get("/api/payments")).status).toBe(403);
    const mine = await agentA.get("/api/payments?status=PENDING_VERIFICATION");
    expect(mine.status).toBe(200);
    expect(mine.data.items.length).toBeGreaterThan(0);
    expect(mine.data.items.every((p: { assignedAgentId: string }) => p.assignedAgentId === mine.data.items[0].assignedAgentId)).toBe(true);
    expect((await other.get("/api/payments")).data.items.length).toBe(0);
    expect((await admin.get("/api/payments?status=VERIFIED")).data.items.length).toBeGreaterThan(0);
    expect((await admin.get("/api/payments?status=NOPE")).status).toBe(400);
  });
  it("a verifier who is not assigned to the EMI cannot see or verify the payment (404)", async () => {
    const r = await agentA.post("/api/collections", body(emis[4], "5"));
    expect((await verifier.post(`/api/payments/${r.data.id}/verify`)).status).toBe(404);
    expect((await other.get(`/api/payments/${r.data.id}/proof`)).status).toBe(404);
  });
  it("maker-checker: a non-admin cannot verify or reject their own entry", async () => {
    const r = await maker.post("/api/collections", body(makerEmi, "100"));
    expect(r.status).toBe(200);
    expect((await maker.post(`/api/payments/${r.data.id}/verify`)).status).toBe(403);
    expect((await maker.post(`/api/payments/${r.data.id}/reject`, { reason: "my own entry" })).status).toBe(403);
    expect((await admin.post(`/api/payments/${r.data.id}/verify`)).status).toBe(200);
  });
  it("agents cannot record payments on another agent's EMI", async () => {
    expect([403, 404]).toContain((await other.post("/api/collections", body(emis[4], "5"))).status);
  });
});

describe("payment proof (private)", () => {
  const form = (bytes: Uint8Array, name: string, type: string) => { const fd = new FormData(); fd.append("file", new File([bytes as BlobPart], name, { type })); return fd; };
  let payId = "";
  it("owner attaches proof; it is streamed only to authorised users", async () => {
    const r = await agentA.post("/api/collections", body(emis[4], "9"));
    payId = r.data.id;
    expect((await agentA.req("POST", `/api/payments/${payId}/proof`, undefined, form(pdfBytes(300), "slip.pdf", "application/pdf"))).status).toBe(200);
    const g = await agentA.req("GET", `/api/payments/${payId}/proof`);
    expect(g.status).toBe(200);
    expect(g.res.headers.get("content-type")).toBe("application/pdf");
    expect(g.res.headers.get("cache-control")).toContain("no-store");
    expect((await admin.req("GET", `/api/payments/${payId}/proof`)).status).toBe(200);
    expect((await other.req("GET", `/api/payments/${payId}/proof`)).status).toBe(404);
    expect((await anon.req("GET", `/api/payments/${payId}/proof`)).status).toBe(401);
    const row = (await admin.get("/api/payments?status=PENDING_VERIFICATION")).data.items.find((p: { id: string }) => p.id === payId);
    expect(row.hasProof).toBe(true);
    expect(JSON.stringify(row)).not.toMatch(/payment-proofs\//);
  });
  it("rejects wrong types, spoofed content, empty and oversized files", async () => {
    expect((await agentA.req("POST", `/api/payments/${payId}/proof`, undefined, form(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]), "x.pdf", "application/pdf"))).status).toBe(400);
    expect((await agentA.req("POST", `/api/payments/${payId}/proof`, undefined, form(pdfBytes(50), "x.exe", "application/x-msdownload"))).status).toBe(400);
    expect((await agentA.req("POST", `/api/payments/${payId}/proof`, undefined, form(new Uint8Array(0), "e.pdf", "application/pdf"))).status).toBe(400);
    expect((await agentA.req("POST", `/api/payments/${payId}/proof`, undefined, form(pdfBytes(10 * 1024 * 1024 + 1), "big.pdf", "application/pdf"))).status).toBe(400);
  });
  it("only the recorder or an admin can attach proof; none on a rejected payment", async () => {
    expect((await other.req("POST", `/api/payments/${payId}/proof`, undefined, form(pdfBytes(50), "o.pdf", "application/pdf"))).status).toBe(404);
    await admin.post(`/api/payments/${payId}/reject`, { reason: "wrong account" });
    expect((await agentA.req("POST", `/api/payments/${payId}/proof`, undefined, form(pdfBytes(50), "late.pdf", "application/pdf"))).status).toBe(409);
  });
});
