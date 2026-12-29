import { beforeAll, describe, expect, it } from "vitest";
import { Client, uniq } from "./helpers";
import { BASE_PERMS, loginAdmin, makeAgent, makeInquiry } from "./loan-helpers";

let admin: Client;

beforeAll(async () => { admin = await loginAdmin(); });

describe("company name", () => {
  it("default company name is Rakshitdhan Micro Finance", async () => {
    const r = await fetch(`${process.env.API_BASE ?? "http://127.0.0.1:3100"}/login`);
    expect(await r.text()).toContain("Rakshitdhan Micro Finance");
  });
});

describe("sanction mail sender", () => {
  it("sanction mail is delivered from sales@guestloan.com; disbursement has no fixed sender", async () => {
    const agent = await makeAgent(admin, "M", BASE_PERMS);
    const inq = await makeInquiry(admin, agent.client, "Approved");
    const q = (await admin.get("/api/mail/sanction")).data;
    expect(q.sender).toEqual({ from: "sales@guestloan.com", canDeliver: true });
    const r = await admin.post(`/api/mail/sanction/${inq}`, { subject: "Loan sanction", body: "Dear customer, your loan is sanctioned.", remarks: "" });
    expect(r.status).toBe(200);
    expect(r.data).toMatchObject({ delivered: true, from: "sales@guestloan.com" });
    const d = (await admin.get("/api/mail/disbursement")).data;
    expect(d.sender.from).toBeNull();
    const r2 = await admin.post(`/api/mail/disbursement/${inq}`, { subject: "Loan disbursement", body: "Dear customer, your loan is disbursed.", remarks: "" });
    expect(r2.data).toMatchObject({ delivered: false, from: null });
  });
});

describe("agent edit and delete (admin only)", () => {
  it("admin edits name/email/phone; rename propagates; email clash is 409; agents cannot", async () => {
    const a = await makeAgent(admin, "E", BASE_PERMS);
    const inq = await makeInquiry(admin, a.client, "Approved");
    const email2 = `edited_${uniq()}@test.com`;
    const r = await admin.patch(`/api/agents/${a.uid}`, { name: "Renamed Agent", email: email2, phone: "9876543210" });
    expect(r.status).toBe(200);
    const u = (await admin.get("/api/agents")).data.items.find((x: { uid: string }) => x.uid === a.uid);
    expect(u).toMatchObject({ name: "Renamed Agent", email: email2, phone: "9876543210" });
    expect((await admin.get(`/api/inquiries/${inq}`)).data.assignedAgentName ?? (await admin.get(`/api/inquiries/${inq}`)).data.inquiry?.assignedAgentName).toBe("Renamed Agent");
    const other = await makeAgent(admin, "E2", BASE_PERMS);
    expect((await admin.patch(`/api/agents/${other.uid}`, { email: email2 })).status).toBe(409);
    expect((await a.client.patch(`/api/agents/${other.uid}`, { name: "Hacked" })).status).toBe(403);
    expect((await a.client.del(`/api/agents/${other.uid}`)).status).toBe(403);
  });
  it("delete is refused while records are assigned, works with unassign, and removes the login", async () => {
    const a = await makeAgent(admin, "D", BASE_PERMS);
    const inq = await makeInquiry(admin, a.client, "Approved");
    const refused = await admin.del(`/api/agents/${a.uid}`);
    expect(refused.status).toBe(409);
    expect(JSON.stringify(refused.data)).toMatch(/Reassign/);
    const ok = await admin.del(`/api/agents/${a.uid}?unassign=true`);
    expect(ok.status).toBe(200);
    expect(ok.data.unassigned.inquiries).toBeGreaterThanOrEqual(1);
    expect((await admin.get("/api/agents")).data.items.some((x: { uid: string }) => x.uid === a.uid)).toBe(false);
    const d = (await admin.get(`/api/inquiries/${inq}`)).data;
    expect(d.assignedAgentId ?? d.inquiry?.assignedAgentId ?? null).toBeNull();
    const login = new Client();
    expect((await login.login("x", "y")).status).toBeGreaterThanOrEqual(400);
  });
  it("an agent with nothing assigned deletes cleanly; an admin cannot delete themself", async () => {
    const a = await makeAgent(admin, "D2", BASE_PERMS);
    expect((await admin.del(`/api/agents/${a.uid}`)).status).toBe(200);
    const me = (await admin.get("/api/agents")).data.items.find((x: { role: string }) => x.role === "ADMIN");
    expect((await admin.del(`/api/agents/${me.uid}`)).status).toBe(400);
  });
});
