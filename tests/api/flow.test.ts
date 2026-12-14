import { beforeAll, describe, expect, it } from "vitest";
import { ADMIN, BASE, Client, pdfBytes, uniq } from "./helpers";
import { payAndVerify } from "./pay-helpers";

const admin = new Client();
const agent = new Client();
const anon = new Client();
const agent2 = new Client();
let agentUid = "";
let agent2Uid = "";
let inquiryId = "";
let emiId = "";
const sfx = uniq();
const agentEmail = `agent_${sfx}@test.com`;
const agent2Email = `agent2_${sfx}@test.com`;
const pan = "ABCDE1234F";
const today = new Date().toISOString().slice(0, 10);
const past = new Date(Date.now() - 10 * 86400000).toISOString().slice(0, 10);

const customer = { name: `Ravi Kumar ${sfx}`, email: `ravi_${sfx}@mail.com`, phone: "9876543210", address: "12 MG Road, Pune", pan, residenceType: "Owned" as const };
const ids = (items: { id: string }[]) => items.map((i) => i.id);

beforeAll(async () => {
  expect((await admin.login(ADMIN.email, ADMIN.password)).status).toBe(200);
});

describe("auth", () => {
  it("rejects anonymous API access", async () => {
    expect((await anon.get("/api/inquiries")).status).toBe(401);
    expect((await anon.get("/api/agents")).status).toBe(401);
  });
  it("rejects bad token", async () => {
    const r = await fetch(`${BASE}/api/auth/session`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ idToken: "x".repeat(30) }) });
    expect(r.status).toBe(401);
  });
});

describe("agent management & permissions", () => {
  it("admin creates agents with limited permissions", async () => {
    const r = await admin.post("/api/agents", { name: "Agent One", email: agentEmail, password: "AgentPass123", permissions: ["inquiry.view", "inquiry.create", "documents.view", "documents.upload"] });
    expect(r.status).toBe(200);
    agentUid = r.data.uid;
    const r2 = await admin.post("/api/agents", { name: "Agent Two", email: agent2Email, password: "AgentPass123", permissions: ["inquiry.view", "inquiry.create", "collections.view"] });
    agent2Uid = r2.data.uid;
    expect((await agent.login(agentEmail, "AgentPass123")).status).toBe(200);
    expect((await agent2.login(agent2Email, "AgentPass123")).status).toBe(200);
  });
  it("agent cannot access admin APIs or change own permissions", async () => {
    expect((await agent.get("/api/agents")).status).toBe(403);
    expect((await agent.patch(`/api/agents/${agentUid}`, { permissions: ["inquiry.assign"] })).status).toBe(403);
    expect((await agent.req("PUT", "/api/settings", {})).status).toBe(403);
  });
  it("agent blocked from non-granted modules", async () => {
    expect((await agent.get("/api/emis")).status).toBe(403);
    expect((await agent.get("/api/applications")).status).toBe(403);
    expect((await agent.get("/api/daily-sales")).status).toBe(403);
  });
  it("ignores role field smuggled in agent creation", async () => {
    const r = await admin.post("/api/agents", { name: "X Y", email: `s_${sfx}@t.com`, password: "AgentPass123", role: "ADMIN" });
    expect(r.data.role).toBe("AGENT");
  });
});

describe("inquiry lifecycle", () => {
  it("validates input", async () => {
    expect((await agent.post("/api/inquiries", { customer: { name: "A" } })).status).toBe(400);
    expect((await agent.post("/api/inquiries", { customer: { ...customer, pan: "BAD" } })).status).toBe(400);
  });
  it("agent creates an inquiry, auto-assigned to self", async () => {
    const r = await agent.post("/api/inquiries", { customer });
    expect(r.status).toBe(200);
    expect(r.data.inquiryNo).toMatch(/^INQ-\d{6}$/);
    inquiryId = r.data.id;
    const d = await agent.get(`/api/inquiries/${inquiryId}`);
    expect(d.data.inquiry.assignedAgentId).toBe(agentUid);
    expect(d.data.inquiry.status).toBe("In Process");
  });
  it("masks PAN for users without full-PAN permission", async () => {
    const d = await agent.get(`/api/inquiries/${inquiryId}`);
    expect(d.data.customer.pan).toBeUndefined();
    expect(d.data.customer.panMasked).toBe("ABXXXXX34F");
    expect(JSON.stringify(d.data)).not.toContain(pan);
    expect((await admin.get(`/api/inquiries/${inquiryId}`)).data.customer.pan).toBe(pan);
  });
  it("other agents cannot see it", async () => {
    expect((await agent2.get(`/api/inquiries/${inquiryId}`)).status).toBe(404);
    expect(ids((await agent2.get("/api/inquiries")).data.items)).not.toContain(inquiryId);
  });
  it("edit requires permission", async () => {
    expect((await agent.patch(`/api/inquiries/${inquiryId}`, { remarks: "x" })).status).toBe(403);
    expect((await admin.patch(`/api/inquiries/${inquiryId}`, { remarks: "Called customer", customer: { phone: "9999988888" } })).status).toBe(200);
    const d = await admin.get(`/api/inquiries/${inquiryId}`);
    expect(d.data.customer.phone).toBe("9999988888");
    expect(d.data.history.some((h: { text: string }) => h.text.startsWith("Updated"))).toBe(true);
  });
  it("search and filters work", async () => {
    expect(ids((await admin.get(`/api/inquiries?q=${encodeURIComponent(`ravi ${sfx}`)}`)).data.items)).toContain(inquiryId);
    expect(ids((await admin.get(`/api/inquiries?status=In%20Process&agentId=${agentUid}`)).data.items)).toContain(inquiryId);
    expect((await admin.get(`/api/inquiries?status=Completed&agentId=${agentUid}`)).data.items.length).toBe(0);
    expect(ids((await admin.get(`/api/inquiries?from=${today}&to=${today}&q=${encodeURIComponent(`ravi ${sfx}`)}`)).data.items)).toContain(inquiryId);
  });
  it("assign / reassign requires permission", async () => {
    expect((await agent.post(`/api/inquiries/${inquiryId}/assign`, { agentId: agent2Uid })).status).toBe(403);
    expect((await admin.post(`/api/inquiries/${inquiryId}/assign`, { agentId: agent2Uid })).status).toBe(200);
    expect((await agent2.get(`/api/inquiries/${inquiryId}`)).status).toBe(200);
    expect((await agent.get(`/api/inquiries/${inquiryId}`)).status).toBe(404);
    expect((await admin.post(`/api/inquiries/${inquiryId}/assign`, { agentId: agentUid })).status).toBe(200);
    expect((await admin.post(`/api/inquiries/${inquiryId}/assign`, { agentId: "nope" })).status).toBe(400);
  });
});

describe("documents", () => {
  const upload = (cl: Client, key: string, type = "application/pdf", size = 100) => {
    const fd = new FormData();
    fd.append("file", new File([pdfBytes(size)], "doc.pdf", { type }));
    return cl.req("POST", `/api/inquiries/${inquiryId}/documents/${key}`, undefined, fd);
  };
  const row = async (key: string) => (await admin.get(`/api/inquiries/${inquiryId}/checklist`)).data.rows.find((r: { key: string }) => r.key === key);

  it("checklist has the notebook items and 0% completion", async () => {
    const c = await agent.get(`/api/inquiries/${inquiryId}/checklist`);
    expect(c.status).toBe(200);
    const keys = c.data.rows.map((r: { key: string }) => r.key);
    expect(keys).toEqual(expect.arrayContaining(["aadhaar", "pan", "emp_id_card", "emp_offer_letter", "salary_slips", "bank_statements", "res_electricity", "email", "home_address", "office_address", "salary_date"]));
    expect(keys).not.toContain("res_rent");
    expect(c.data.summary.completion).toBe(0);
  });
  it("rejects bad file types / oversize", async () => {
    expect((await upload(agent, "aadhaar", "text/html")).status).toBe(400);
    expect((await upload(agent, "aadhaar", "application/pdf", 11 * 1024 * 1024)).status).toBe(400);
  });
  it("uploads, then agent cannot verify", async () => {
    expect((await upload(agent, "aadhaar")).status).toBe(200);
    expect((await row("aadhaar")).status).toBe("Pending Verification");
    expect((await agent.patch(`/api/inquiries/${inquiryId}/documents/aadhaar`, { action: "verify" })).status).toBe(403);
  });
  it("download is permission-gated and streams the file", async () => {
    const u = `/api/documents/file?inquiryId=${inquiryId}&itemKey=aadhaar&index=0&download=1`;
    expect((await agent.get(u)).status).toBe(403);
    const ok = await admin.get(u);
    expect(ok.status).toBe(200);
    expect(ok.res.headers.get("content-disposition")).toContain("attachment");
    expect((await agent2.get(u)).status).toBe(403);
  });
  it("verify / reject / re-upload flow records verifier and date", async () => {
    const p = `/api/inquiries/${inquiryId}/documents/aadhaar`;
    expect((await admin.patch(p, { action: "reject" })).status).toBe(400);
    expect((await admin.patch(p, { action: "reject", reason: "Blurry" })).status).toBe(200);
    let r = await row("aadhaar");
    expect(r.status).toBe("Rejected");
    expect(r.rejectionReason).toBe("Blurry");
    expect((await upload(agent, "aadhaar")).status).toBe(200);
    expect((await admin.patch(p, { action: "request_reupload", reason: "Need colour copy" })).status).toBe(200);
    expect((await row("aadhaar")).status).toBe("Re-upload Required");
    expect((await upload(agent, "aadhaar")).status).toBe(200);
    expect((await admin.patch(p, { action: "verify" })).status).toBe(200);
    r = await row("aadhaar");
    expect(r.status).toBe("Verified");
    expect(r.verifiedByName).toBeTruthy();
    expect(r.verifiedAt).toBeTruthy();
    const c = await admin.get(`/api/inquiries/${inquiryId}/checklist`);
    expect(c.data.summary.completion).toBeGreaterThan(0);
    expect((await upload(agent, "aadhaar")).status).toBe(409);
  });
  it("info items verify only when a value exists", async () => {
    expect((await admin.patch(`/api/inquiries/${inquiryId}/documents/office_address`, { action: "verify" })).status).toBe(400);
    expect((await admin.patch(`/api/inquiries/${inquiryId}/documents/email`, { action: "verify" })).status).toBe(200);
  });
  it("multi-file items need 3 files before verification", async () => {
    await upload(admin, "salary_slips");
    expect((await admin.patch(`/api/inquiries/${inquiryId}/documents/salary_slips`, { action: "verify" })).status).toBe(400);
  });
});

describe("application status", () => {
  it("agent without application.edit is blocked", async () => {
    expect((await agent.post(`/api/inquiries/${inquiryId}/status`, { status: "Approved" })).status).toBe(403);
  });
  it("admin changes status and history records it", async () => {
    expect((await admin.post(`/api/inquiries/${inquiryId}/status`, { status: "Verification Pending", remarks: "Docs in" })).status).toBe(200);
    expect((await admin.post(`/api/inquiries/${inquiryId}/status`, { status: "Approved" })).status).toBe(200);
    expect((await admin.post(`/api/inquiries/${inquiryId}/status`, { status: "Bogus" })).status).toBe(400);
    const h = await admin.get(`/api/inquiries/${inquiryId}/status`);
    expect(h.data.history.length).toBeGreaterThanOrEqual(3);
    expect(h.data.history[0].to).toBe("Approved");
    expect(ids((await admin.get("/api/applications?status=Approved")).data.items.map((a: { id: string }) => ({ id: a.id })))).toContain(inquiryId);
  });
  it("agent with application.edit but not approve cannot approve", async () => {
    await admin.patch(`/api/agents/${agentUid}`, { permissions: ["inquiry.view", "application.view", "application.edit", "collections.view", "collections.record_payment"] });
    await admin.post(`/api/inquiries/${inquiryId}/status`, { status: "In Process" });
    expect((await agent.post(`/api/inquiries/${inquiryId}/status`, { status: "Documentation Pending" })).status).toBe(200);
    expect((await agent.post(`/api/inquiries/${inquiryId}/status`, { status: "Approved" })).status).toBe(403);
  });
});

describe("collections", () => {
  it("only manage_emi users create EMIs", async () => {
    expect((await agent.post("/api/emis", { inquiryId, dueDate: past, amount: "5000.50" })).status).toBe(403);
    const r = await admin.post("/api/emis", { inquiryId, dueDate: past, amount: "5000.50", count: 2 });
    expect(r.status).toBe(200);
    emiId = r.data.ids[0];
    // second overdue EMI (monthly series puts #2 in the future) used by the defaulter test
    expect((await admin.post("/api/emis", { inquiryId, dueDate: past, amount: "5000.50", installmentNo: 3 })).status).toBe(200);
  });
  it("overdue calculation and money precision", async () => {
    const e = (await admin.get(`/api/emis?inquiryId=${inquiryId}`)).data.items.find((x: { id: string }) => x.id === emiId);
    expect(e.amountMinor).toBe(500050);
    expect(e.overdueDays).toBe(10);
    expect(e.displayStatus).toBe("Overdue");
    expect(ids((await admin.get("/api/emis?status=overdue")).data.items)).toContain(emiId);
  });
  const base = () => ({ emiId, collectedDate: today, platform: "PhonePe", paymentMode: "UPI" });
  it("validates collection input", async () => {
    expect((await agent.post("/api/collections", { ...base(), amount: "100" })).status).toBe(400);
    expect((await agent.post("/api/collections", { ...base(), amount: "0.001", transactionId: "T1" })).status).toBe(400);
    expect((await agent.post("/api/collections", { ...base(), amount: "9999999", transactionId: "T2" })).status).toBe(400);
  });
  it("records partial then full payment; duplicate txn rejected", async () => {
    expect((await payAndVerify(agent, admin, { ...base(), amount: "1000.25", transactionId: `TXN${sfx}1` })).status).toBe(200);
    expect((await agent.post("/api/collections", { ...base(), amount: "10", transactionId: `TXN${sfx}1` })).status).toBe(409);
    let e = (await admin.get(`/api/emis?inquiryId=${inquiryId}`)).data.items.find((x: { id: string }) => x.id === emiId);
    expect(e.paidMinor).toBe(100025);
    expect(e.outstandingMinor).toBe(400025);
    expect((await payAndVerify(agent, admin, { ...base(), amount: "4000.25", transactionId: `TXN${sfx}2` })).status).toBe(200);
    e = (await admin.get(`/api/emis?inquiryId=${inquiryId}`)).data.items.find((x: { id: string }) => x.id === emiId);
    expect(e.open).toBe(false);
    expect(e.displayStatus).toBe("Paid");
    expect((await agent.post("/api/collections", { ...base(), amount: "1", transactionId: `TXN${sfx}3` })).status).toBe(409);
  });
  it("paid EMI cannot be deleted/edited; payment history kept", async () => {
    expect((await admin.del(`/api/emis/${emiId}`)).status).toBe(409);
    expect((await admin.patch(`/api/emis/${emiId}`, { amount: "1" })).status).toBe(409);
    const h = await admin.get(`/api/emis/${emiId}`);
    expect(h.data.items.length).toBe(2);
    expect(h.data.items[0].enteredByName).toBe("Agent One");
  });
  it("archive blocked when EMIs exist", async () => {
    await admin.patch(`/api/agents/${agentUid}`, { permissions: ["inquiry.view", "inquiry.archive"] });
    expect((await agent.post(`/api/inquiries/${inquiryId}/archive`)).status).toBe(409);
  });
  it("defaulter search by PAN; masked for restricted users", async () => {
    await admin.patch(`/api/agents/${agentUid}`, { permissions: ["collections.view"] });
    const adm = await admin.get(`/api/defaulters?pan=${pan}`);
    expect(adm.data.items.length).toBe(1);
    expect(adm.data.items[0].pan).toBe(pan);
    expect(adm.data.items[0].outstandingMinor).toBe(500050);
    expect(adm.data.items[0].overdueDays).toBeGreaterThanOrEqual(9);
    const ag = await agent.get(`/api/defaulters?pan=${pan}`);
    expect(ag.data.items[0].pan).toBeUndefined();
    expect(ag.data.items[0].panMasked).toMatch(/^AB/);
    expect((await agent.get("/api/defaulters?pan=ABC")).status).toBe(400);
    expect((await admin.get("/api/defaulters?pan=ZZZZZ0000Z")).data.items.length).toBe(0);
  });
});

describe("reports, fees, notifications, settings", () => {
  it("daily sales & collections summaries + CSV export", async () => {
    expect((await admin.get("/api/daily-sales")).data.total).toBeGreaterThanOrEqual(1);
    const c = await admin.get("/api/daily-collections");
    expect(c.data.count).toBeGreaterThanOrEqual(2);
    expect(c.data.totalMinor).toBeGreaterThanOrEqual(500050);
    const csv = await admin.get("/api/daily-collections/export");
    expect(csv.status).toBe(200);
    expect(csv.data).toContain("Transaction ID");
    expect((await agent.get("/api/daily-collections/export")).status).toBe(403);
    expect((await admin.get("/api/daily-sales/export")).status).toBe(200);
  });
  it("fee updates lifecycle", async () => {
    const d = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
    const r = await admin.post("/api/fee-updates", { title: "Processing fee revision", dueDate: d });
    expect(r.status).toBe(200);
    expect((await admin.patch(`/api/fee-updates/${r.data.id}`, { updatedDate: d, remarks: "Done" })).status).toBe(200);
    expect((await admin.del(`/api/fee-updates/${r.data.id}`)).status).toBe(409);
    expect((await agent.post("/api/fee-updates", { title: "xx", dueDate: d })).status).toBe(403);
  });
  it("notifications generated and cron secured", async () => {
    expect((await anon.get("/api/cron/notifications")).status).toBe(401);
    const cron = await fetch(`${BASE}/api/cron/notifications`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET ?? "test-cron-secret"}` } });
    expect(cron.status).toBe(200);
    const n = await admin.get("/api/notifications");
    expect(n.data.items.some((i: { kind: string }) => i.kind === "overdue")).toBe(true);
    expect(n.data.unread).toBeGreaterThan(0);
    expect((await admin.post("/api/notifications", { ids: "all" })).status).toBe(200);
    expect((await admin.get("/api/notifications")).data.unread).toBe(0);
  });
  it("settings: admin updates, agent cannot", async () => {
    const s = (await admin.get("/api/settings")).data;
    expect((await admin.req("PUT", "/api/settings", { ...s, reminderDaysBefore: 4 })).status).toBe(200);
    expect((await admin.get("/api/settings")).data.reminderDaysBefore).toBe(4);
    expect((await agent2.req("PUT", "/api/settings", { ...s })).status).toBe(403);
  });
  it("dashboard returns scoped data", async () => {
    expect((await admin.get("/api/dashboard")).data.totalInquiries).toBeGreaterThanOrEqual(1);
    expect((await agent2.get("/api/dashboard")).status).toBe(200);
  });
  it("deactivated agent loses access", async () => {
    expect((await admin.patch(`/api/agents/${agentUid}`, { active: false })).status).toBe(200);
    expect((await agent.get("/api/auth/me")).status).toBe(401);
    expect((await new Client().login(agentEmail, "AgentPass123")).status).toBe(401);
  });
});
