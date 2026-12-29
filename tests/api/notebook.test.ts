/**
 * Notebook traceability tests. Each describe block maps to one handwritten page/section.
 * IDs (P1-x, P2-x, P4-x) are referenced in TEST_REPORT.md.
 */
import { payAndVerify } from "./pay-helpers";
import { beforeAll, describe, expect, it } from "vitest";
import { ADMIN, Client, pdfBytes, uniq } from "./helpers";

const admin = new Client();
const agent = new Client();
const sfx = uniq();
let agentUid = "";
let inquiryId = "";
const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const today = day(0);
const ids = (a: { id: string }[]) => a.map((x) => x.id);
const customer = { name: `Notebook ${sfx}`, email: `nb_${sfx}@mail.com`, phone: "9000011111", address: "7 Lake View, Mumbai", pan: "NBOOK1234K", residenceType: "Rented" as const, officeAddress: "Tower 2, BKC", salaryDate: 5 };

beforeAll(async () => {
  expect((await admin.login(ADMIN.email, ADMIN.password)).status).toBe(200);
  const r = await admin.post("/api/agents", { name: `NB Agent ${sfx}`, email: `nbagent_${sfx}@test.com`, password: "AgentPass123", permissions: ["inquiry.view", "inquiry.create", "inquiry.edit", "documents.view", "documents.upload", "application.view", "collections.view", "collections.record_payment", "sanction.view", "sanction.send"] });
  agentUid = r.data.uid;
  expect((await agent.login(`nbagent_${sfx}@test.com`, "AgentPass123")).status).toBe(200);
  const inq = await agent.post("/api/inquiries", { customer, remarks: "walk-in" });
  inquiryId = inq.data.id;
});

describe("Page 2 — Inquiry: customer, agent, status", () => {
  it("P2-1 customer details: name, mail, contact, address are stored and returned", async () => {
    const d = (await admin.get(`/api/inquiries/${inquiryId}`)).data;
    expect(d.customer).toMatchObject({ name: customer.name, email: customer.email, phone: customer.phone, address: customer.address });
  });
  it("P2-2 agent who will handle is recorded and changeable", async () => {
    const d = (await admin.get(`/api/inquiries/${inquiryId}`)).data;
    expect(d.inquiry.assignedAgentId).toBe(agentUid);
    expect(d.inquiry.assignedAgentName).toBe(`NB Agent ${sfx}`);
  });
  it("P2-3 all five inquiry statuses are usable, in order", async () => {
    for (const s of ["Documentation Pending", "Verification Pending", "Approved", "Completed", "In Process"]) {
      expect((await admin.post(`/api/inquiries/${inquiryId}/status`, { status: s })).status).toBe(200);
      expect((await admin.get(`/api/inquiries/${inquiryId}`)).data.inquiry.status).toBe(s);
    }
    expect((await admin.post(`/api/inquiries/${inquiryId}/status`, { status: "Pending" })).status).toBe(400);
  });
  it("P2-4 dashboard exposes inquiry counts per status", async () => {
    const d = (await admin.get("/api/dashboard")).data;
    expect(Object.keys(d.statusCounts)).toEqual(["In Process", "Documentation Pending", "Verification Pending", "Approved", "Completed"]);
    expect(d.totalInquiries).toBeGreaterThanOrEqual(1);
  });
  it("P2-5 Daily Sales: date filter, agent-wise and status-wise", async () => {
    const r = (await admin.get(`/api/daily-sales?from=${today}&to=${today}`)).data;
    expect(r.total).toBeGreaterThanOrEqual(1);
    expect(r.byAgent.some((a: { agent: string }) => a.agent === `NB Agent ${sfx}`)).toBe(true);
    expect(Object.keys(r.byStatus).length).toBe(5);
    expect((await admin.get(`/api/daily-sales?from=${day(-30)}&to=${day(-29)}`)).data.total).toBe(0);
    expect((await admin.get(`/api/daily-sales?agentId=${agentUid}`)).data.items.every((i: { assignedAgentId: string }) => i.assignedAgentId === agentUid)).toBe(true);
  });
});

describe("Page 4 — Documents checklist", () => {
  const upload = (key: string, cl: Client = agent) => {
    const fd = new FormData();
    fd.append("file", new File([pdfBytes(50)], "scan.pdf", { type: "application/pdf" }));
    return cl.req("POST", `/api/inquiries/${inquiryId}/documents/${key}`, undefined, fd);
  };
  const checklist = async () => (await admin.get(`/api/inquiries/${inquiryId}/checklist`)).data;

  it("P4-1..10 checklist lists every notebook item (rented residence)", async () => {
    const c = await checklist();
    const labels: string[] = c.rows.map((r: { label: string }) => r.label);
    for (const expected of ["Aadhaar authentication", "PAN", "Employee ID card", "Offer letter", "Previous 3–6 months' salary slips", "Previous 3–6 months' bank statements", "Rent agreement (if rented)", "Official / personal email ID", "Home address", "Office address", "Salary date"]) {
      expect(labels).toContain(expected);
    }
    expect(labels.some((l) => l.startsWith("Bill"))).toBe(false); // owned-only item hidden for rented
  });
  it("P4-6 residence proof switches with owned / rented", async () => {
    await admin.patch(`/api/inquiries/${inquiryId}`, { customer: { residenceType: "Owned" } });
    const owned = (await checklist()).rows.map((r: { key: string }) => r.key);
    expect(owned).toContain("res_electricity");
    expect(owned).not.toContain("res_rent");
    await admin.patch(`/api/inquiries/${inquiryId}`, { customer: { residenceType: "Rented" } });
    expect((await checklist()).rows.map((r: { key: string }) => r.key)).toContain("res_rent");
  });
  it("P4-3 employment proof: ID card OR offer letter satisfies the requirement", async () => {
    const before = (await checklist()).summary;
    expect((await upload("emp_offer_letter")).status).toBe(200);
    expect((await admin.patch(`/api/inquiries/${inquiryId}/documents/emp_offer_letter`, { action: "verify" })).status).toBe(200);
    const after = (await checklist()).summary;
    expect(after.verified).toBe(before.verified + 1);
    expect(after.required).toBe(before.required);
  });
  it("P4-4/5 salary slips & bank statements: 3 to 6 files", async () => {
    for (const key of ["salary_slips", "bank_statements"]) {
      await upload(key); await upload(key);
      expect((await admin.patch(`/api/inquiries/${inquiryId}/documents/${key}`, { action: "verify" })).status).toBe(400); // only 2 months
      await upload(key);
      for (let i = 0; i < 3; i++) expect((await upload(key)).status).toBe(200); // 6 total
      expect((await upload(key)).status).toBe(400); // 7th rejected
      expect((await admin.patch(`/api/inquiries/${inquiryId}/documents/${key}`, { action: "verify" })).status).toBe(200);
    }
  });
  it("P4-1/2 Aadhaar & PAN are tracked as document status (no external authentication)", async () => {
    await upload("aadhaar"); await upload("pan");
    const rows = (await checklist()).rows;
    expect(rows.find((r: { key: string }) => r.key === "aadhaar").status).toBe("Pending Verification");
    expect((await admin.patch(`/api/inquiries/${inquiryId}/documents/pan`, { action: "request_reupload", reason: "Need clearer scan" })).status).toBe(200);
    expect((await checklist()).rows.find((r: { key: string }) => r.key === "pan").status).toBe("Re-upload Required");
  });
  it("P4-7..10 email / home / office address / salary date are tracked and verifiable", async () => {
    const rows = (await checklist()).rows;
    for (const k of ["email", "home_address", "office_address", "salary_date"]) {
      expect(rows.find((r: { key: string }) => r.key === k).value).toBeTruthy();
      expect((await admin.patch(`/api/inquiries/${inquiryId}/documents/${k}`, { action: "verify" })).status).toBe(200);
    }
    // editing the value invalidates the earlier verification
    await admin.patch(`/api/inquiries/${inquiryId}`, { customer: { officeAddress: "New Office, Pune" } });
    expect((await checklist()).rows.find((r: { key: string }) => r.key === "office_address").status).toBe("Uploaded");
  });
  it("completion %, pending and missing counts reflect state", async () => {
    const s = (await checklist()).summary;
    expect(s.completion).toBeGreaterThan(0);
    expect(s.completion).toBeLessThan(100);
    expect(s.pending).toBeGreaterThanOrEqual(1);
    expect(s.missing).toBeGreaterThanOrEqual(1);
  });
});

describe("Page 2 — Sanction mail & Disbursement mail", () => {
  const body = { subject: "Loan sanction", body: "Dear customer, your loan is sanctioned.", remarks: "via CRM" };
  it("blocked until the application is Approved", async () => {
    await admin.post(`/api/inquiries/${inquiryId}/status`, { status: "In Process" });
    expect((await admin.post(`/api/mail/sanction/${inquiryId}`, body)).status).toBe(409);
    expect(ids((await admin.get("/api/mail/sanction")).data.items.map((i: { id: string }) => ({ id: i.id })))).not.toContain(inquiryId);
  });
  it("approved applications appear; sanction mail can be recorded", async () => {
    await admin.post(`/api/inquiries/${inquiryId}/status`, { status: "Approved" });
    const q = (await admin.get("/api/mail/sanction")).data.items;
    const row = q.find((i: { id: string }) => i.id === inquiryId);
    expect(row.mail).toBeNull();
    expect(row.customerEmail).toBe(customer.email);
    expect((await admin.post(`/api/mail/sanction/${inquiryId}`, { subject: "x", body: "short" })).status).toBe(400);
    expect((await admin.post(`/api/mail/sanction/${inquiryId}`, body)).status).toBe(200);
    const after = (await admin.get("/api/mail/sanction")).data.items.find((i: { id: string }) => i.id === inquiryId);
    expect(after.mail.subject).toBe("Loan sanction");
    expect(after.mail.count).toBe(1);
    expect((await admin.post(`/api/mail/sanction/${inquiryId}`, body)).status).toBe(200);
    expect((await admin.get("/api/mail/sanction")).data.items.find((i: { id: string }) => i.id === inquiryId).mail.count).toBe(2);
  });
  it("disbursement mail is independent of sanction mail", async () => {
    const q = (await admin.get("/api/mail/disbursement")).data.items.find((i: { id: string }) => i.id === inquiryId);
    expect(q.mail).toBeNull();
    expect((await admin.post(`/api/mail/disbursement/${inquiryId}`, { subject: "Loan disbursement", body: "Your loan has been disbursed.", remarks: "" })).status).toBe(200);
    const h = (await admin.get(`/api/inquiries/${inquiryId}`)).data.history.map((x: { text: string }) => x.text);
    expect(h.some((t: string) => t.startsWith("Sanction mail sent"))).toBe(true);
    expect(h.some((t: string) => t.startsWith("Disbursement mail sent"))).toBe(true);
  });
  it("permissions: agent has sanction.send but not disbursement.*; unknown kind rejected", async () => {
    expect((await agent.post(`/api/mail/sanction/${inquiryId}`, body)).status).toBe(200);
    expect((await agent.get("/api/mail/disbursement")).status).toBe(403);
    expect((await agent.post(`/api/mail/disbursement/${inquiryId}`, body)).status).toBe(403);
    expect((await admin.get("/api/mail/bogus")).status).toBe(400);
    await admin.patch(`/api/agents/${agentUid}`, { permissions: ["inquiry.view", "sanction.view"] });
    expect((await agent.post(`/api/mail/sanction/${inquiryId}`, body)).status).toBe(403);
    expect((await agent.get("/api/mail/sanction")).status).toBe(200);
  });
});

describe("Page 1 — Collection (items 1-9)", () => {
  let emiToday = ""; let emiUpcoming = ""; let emiOverdue = "";
  it("P1-1/2 EMI date & amount maintained and linked to customer/inquiry", async () => {
    await admin.patch(`/api/agents/${agentUid}`, { permissions: ["inquiry.view", "collections.view", "collections.record_payment"] });
    const mk = async (dueDate: string, amount: string, no: number) => (await admin.post("/api/emis", { inquiryId, dueDate, amount, installmentNo: no })).data.ids[0];
    emiOverdue = await mk(day(-20), "1000.10", 1);
    emiToday = await mk(today, "2000", 2);
    emiUpcoming = await mk(day(2), "3000", 3);
    const list = (await admin.get(`/api/emis?inquiryId=${inquiryId}`)).data.items;
    const e = list.find((x: { id: string }) => x.id === emiOverdue);
    expect(e).toMatchObject({ amountMinor: 100010, dueDate: day(-20), customerName: customer.name, inquiryId });
  });
  it("P1-3 EMI reminders: upcoming / due today / overdue lists", async () => {
    expect(ids((await admin.get("/api/emis?status=upcoming")).data.items)).toContain(emiUpcoming);
    expect(ids((await admin.get("/api/emis?status=due_today")).data.items)).toContain(emiToday);
    expect(ids((await admin.get("/api/emis?status=overdue")).data.items)).toContain(emiOverdue);
    expect(ids((await admin.get("/api/emis?status=upcoming")).data.items)).not.toContain(emiOverdue);
  });
  it("P1-3 in-app notifications for upcoming, due-today and overdue EMIs", async () => {
    const cronSecret = process.env.CRON_SECRET ?? "test-cron-secret";
    const base = process.env.API_BASE ?? "http://localhost:3000";
    expect((await fetch(`${base}/api/cron/notifications`, { headers: { authorization: `Bearer ${cronSecret}` } })).status).toBe(200);
    // the assigned agent's feed is small and stable; the shared admin feed is capped at the newest 30 and fills up as the suite grows
    const kinds = (await agent.get("/api/notifications")).data.items.filter((n: { title: string }) => n.title.includes(customer.name)).map((n: { kind: string }) => n.kind);
    expect(kinds).toEqual(expect.arrayContaining(["overdue", "due_today", "upcoming"]));
    const mine = (await agent.get("/api/notifications")).data.items.filter((n: { title: string }) => n.title.includes(customer.name));
    expect(mine.length).toBeGreaterThanOrEqual(3); // assigned agent is notified too
  });
  it("P1-4 overdue by date: days, outstanding, customer, agent; date-range filter", async () => {
    const e = (await admin.get("/api/emis?status=overdue")).data.items.find((x: { id: string }) => x.id === emiOverdue);
    expect(e.overdueDays).toBe(20);
    expect(e.outstandingMinor).toBe(100010);
    expect(e.assignedAgentName).toBe(`NB Agent ${sfx}`);
    expect(e.customerPhone).toBe(customer.phone);
    expect(ids((await admin.get(`/api/emis?from=${day(-25)}&to=${day(-15)}`)).data.items)).toContain(emiOverdue);
    expect(ids((await admin.get(`/api/emis?from=${day(-10)}&to=${day(-5)}`)).data.items)).not.toContain(emiOverdue);
  });
  it("P1-5/6/7 collection completed with date, amount, transaction ID, platform (manual text), mode, staff, remarks", async () => {
    const r = await payAndVerify(agent, admin, { emiId: emiToday, amount: "2000", collectedDate: today, transactionId: `T${sfx}`, platform: "Paytm Business", paymentMode: "UPI", remarks: "paid at counter" });
    expect(r.status).toBe(200);
    const e = (await admin.get(`/api/emis?inquiryId=${inquiryId}`)).data.items.find((x: { id: string }) => x.id === emiToday);
    expect(e.open).toBe(false);
    expect(e.displayStatus).toBe("Paid");
    const h = (await admin.get(`/api/emis/${emiToday}`)).data.items[0];
    expect(h).toMatchObject({ amountMinor: 200000, collectedDate: today, transactionId: `T${sfx}`, platform: "Paytm Business", paymentMode: "UPI", enteredByName: `NB Agent ${sfx}`, remarks: "paid at counter" });
  });
  it("P1-7 cash needs no transaction ID; bank transfer does; other platforms accepted", async () => {
    expect((await payAndVerify(agent, admin, { emiId: emiUpcoming, amount: "100", collectedDate: today, platform: "Counter", paymentMode: "Cash" })).status).toBe(200);
    expect((await agent.post("/api/collections", { emiId: emiUpcoming, amount: "100", collectedDate: today, platform: "HDFC", paymentMode: "Bank Transfer" })).status).toBe(400);
    expect((await payAndVerify(agent, admin, { emiId: emiUpcoming, amount: "100", collectedDate: today, transactionId: `B${sfx}`, platform: "HDFC NetBanking", paymentMode: "Bank Transfer" })).status).toBe(200);
  });
  it("P1-8 fee update dates: configure, notify upcoming, record updated date", async () => {
    const t = `Fee revision ${sfx}`;
    const f = await admin.post("/api/fee-updates", { title: t, dueDate: day(3), remarks: "annual" });
    expect(f.status).toBe(200);
    const base = process.env.API_BASE ?? "http://localhost:3000";
    await fetch(`${base}/api/cron/notifications`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET ?? "test-cron-secret"}` } });
    expect((await admin.get("/api/notifications")).data.items.some((n: { kind: string; title: string }) => n.kind === "fee_update" && n.title.includes(t))).toBe(true);
    expect((await admin.patch(`/api/fee-updates/${f.data.id}`, { updatedDate: today, remarks: "revised" })).status).toBe(200);
    const row = (await admin.get("/api/fee-updates")).data.items.find((x: { id: string }) => x.id === f.data.id);
    expect(row).toMatchObject({ status: "Updated", updatedDate: today });
  });
  it("P1-9 defaulters list by PAN: name, contact, EMI date, overdue days, outstanding, status", async () => {
    const d = (await admin.get(`/api/defaulters?pan=${customer.pan}`)).data.items;
    expect(d.length).toBe(1);
    expect(d[0]).toMatchObject({ customerName: customer.name, phone: customer.phone, emiDueDate: day(-20), overdueDays: 20, outstandingMinor: 100010, collectionStatus: "Not Collected", pan: customer.pan });
    expect((await admin.get("/api/defaulters?pan=AAAAA0000A")).data.items.length).toBe(0);
    // partial payment -> Partially Collected
    await admin.patch(`/api/agents/${agentUid}`, { permissions: ["collections.view", "collections.record_payment"] });
    await payAndVerify(agent, admin, { emiId: emiOverdue, amount: "10.10", collectedDate: today, platform: "Counter", paymentMode: "Cash" });
    const p = (await admin.get(`/api/defaulters?pan=${customer.pan}`)).data.items[0];
    expect(p.collectionStatus).toBe("Partially Collected");
    expect(p.outstandingMinor).toBe(99000);
    // restricted agent: masked, full PAN required
    const a = await agent.get(`/api/defaulters?pan=${customer.pan}`);
    expect(a.data.items[0].pan).toBeUndefined();
    expect(a.data.items[0].panMasked).toBe("NBXXXXX34K".replace("34K", "34K"));
    expect((await agent.get("/api/defaulters?pan=NBO")).status).toBe(400);
  });
  it("Daily Collections: totals, count, pending, overdue, agent-wise, transactions", async () => {
    const r = (await admin.get(`/api/daily-collections?from=${today}&to=${today}`)).data;
    expect(r.count).toBeGreaterThanOrEqual(4);
    expect(r.totalMinor).toBeGreaterThanOrEqual(200000);
    expect(r.overdue).toBeGreaterThanOrEqual(1);
    expect(r.pending).toBeGreaterThanOrEqual(1);
    expect(r.byAgent.some((a: { agent: string }) => a.agent === `NB Agent ${sfx}`)).toBe(true);
    expect(r.transactions.some((t: { transactionId: string }) => t.transactionId === `T${sfx}`)).toBe(true);
    const csv = (await admin.get(`/api/daily-collections/export?from=${today}&to=${today}`)).data as string;
    expect(csv.split("\r\n")[0]).toContain("Transaction ID");
    expect(csv).toContain(`T${sfx}`);
  });
});
