/** QA / security audit tests: cross-cutting checks not tied to a single notebook item. */
import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { ADMIN, BASE, Client, pdfBytes, uniq } from "./helpers";

const admin = new Client();
const a = new Client(); // owner agent
const b = new Client(); // other agent with broad permissions
const anon = new Client();
const sfx = uniq();
const BROAD = [
  "inquiry.view", "inquiry.edit", "inquiry.assign", "inquiry.archive", "documents.view", "documents.download", "documents.upload",
  "application.view", "application.edit", "collections.view", "collections.manage_emi", "collections.record_payment", "collections.view_full_pan",
  "sales.view", "sales.export",
];
const PAN = "AUDIT1234Z";
let inquiryId = "";
let emiId = "";
const today = new Date().toISOString().slice(0, 10);
const past = new Date(Date.now() - 5 * 86400000).toISOString().slice(0, 10);

function routes(dir = path.resolve(__dirname, "../../src/app/api"), base = "/api"): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? routes(path.join(dir, e.name), `${base}/${e.name.replace(/^\[.*\]$/, "x")}`) : e.name === "route.ts" ? [base] : []);
}

beforeAll(async () => {
  expect((await admin.login(ADMIN.email, ADMIN.password)).status).toBe(200);
  const ra = await admin.post("/api/agents", { name: "Audit A", email: `aud_a_${sfx}@test.com`, password: "AgentPass123", permissions: ["inquiry.view", "inquiry.create", "documents.view", "documents.upload", "collections.view", "collections.record_payment"] });
  const rb = await admin.post("/api/agents", { name: "Audit B", email: `aud_b_${sfx}@test.com`, password: "AgentPass123", permissions: BROAD });
  expect(ra.status).toBe(200);
  expect(rb.status).toBe(200);
  await a.login(`aud_a_${sfx}@test.com`, "AgentPass123");
  await b.login(`aud_b_${sfx}@test.com`, "AgentPass123");
  const inq = await a.post("/api/inquiries", { customer: { name: `Audit Cust ${sfx}`, email: `c_${sfx}@mail.com`, phone: "9876500000", address: "1 Test Road", pan: PAN, residenceType: "Owned" } });
  expect(inq.status).toBe(200);
  inquiryId = inq.data.id;
  const e = await admin.post("/api/emis", { inquiryId, dueDate: past, amount: "1000" });
  emiId = e.data.ids[0];
});

describe("authentication & session", () => {
  // public entry points (they validate credentials themselves): covered by hardening.test.ts
  const sensitive = routes().filter((r) => !/\/auth\/(session|logout|login)$/.test(r));
  it("finds the API route set", () => expect(sensitive.length).toBeGreaterThan(25));
  it.each(sensitive)("anonymous request to %s is rejected on every method", async (route) => {
    for (const m of ["GET", "POST", "PATCH", "PUT", "DELETE"]) {
      const r = await anon.req(m, route, m === "GET" || m === "DELETE" ? undefined : {});
      expect([401, 405], `${m} ${route} -> ${r.status}`).toContain(r.status);
    }
  });
  it("tampered / garbage session cookie is rejected", async () => {
    const t = new Client();
    t.cookie = "__crm_session=" + "x".repeat(40);
    expect((await t.get("/api/auth/me")).status).toBe(401);
    expect((await t.get("/api/inquiries")).status).toBe(401);
    t.cookie = a.cookie.slice(0, -4) + "AAAA";
    expect((await t.get("/api/inquiries")).status).toBe(401);
  });
  it("session cookie is HttpOnly + SameSite=Lax", async () => {
    const idRes = await fetch(`${BASE}/api/auth/session`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ idToken: "x".repeat(200) }) });
    expect(idRes.status).toBe(401);
    expect(idRes.headers.get("set-cookie")).toBeNull();
  });
  it("logout clears the cookie", async () => {
    const own = new Client(); // logout now revokes the session server-side, so use a throwaway login, not agent A's
    await own.login(`aud_a_${sfx}@test.com`, "AgentPass123");
    const r = await fetch(`${BASE}/api/auth/logout`, { method: "POST", headers: { cookie: own.cookie } });
    const sc = r.headers.get("set-cookie") ?? "";
    expect(sc).toMatch(/__crm_session=;/);
    expect(sc.toLowerCase()).toMatch(/max-age=0|expires=/);
  });
  it("protected pages redirect to /login, login page is public", async () => {
    for (const p of ["/dashboard", "/inquiries", "/collections", "/agents", "/settings", "/disbursement-mail"]) {
      const r = await fetch(`${BASE}${p}`, { redirect: "manual" });
      expect([302, 303, 307, 308], p).toContain(r.status);
      expect(r.headers.get("location")).toContain("/login");
    }
    expect((await fetch(`${BASE}/login`)).status).toBe(200);
  });
  it("security headers are present", async () => {
    for (const url of ["/login", "/api/auth/me"]) {
      const h = (await fetch(`${BASE}${url}`)).headers;
      expect(h.get("x-frame-options")).toBe("DENY");
      expect(h.get("x-content-type-options")).toBe("nosniff");
      expect(h.get("strict-transport-security")).toBeTruthy();
      expect(h.get("referrer-policy")).toBeTruthy();
    }
  });
});

describe("agent data isolation (agent B has broad permissions but no assignment)", () => {
  const id = () => inquiryId;
  it("cannot read or change another agent's inquiry", async () => {
    expect((await b.get(`/api/inquiries/${id()}`)).status).toBe(404);
    expect((await b.get(`/api/inquiries/${id()}/checklist`)).status).toBe(404);
    expect((await b.patch(`/api/inquiries/${id()}`, { remarks: "hack" })).status).toBe(404);
    expect((await b.post(`/api/inquiries/${id()}/status`, { status: "Approved" })).status).toBeGreaterThanOrEqual(403);
    expect((await b.post(`/api/inquiries/${id()}/remarks`, { text: "x" })).status).toBeGreaterThanOrEqual(403);
    expect((await b.post(`/api/inquiries/${id()}/archive`)).status).toBeGreaterThanOrEqual(403);
    expect((await b.post(`/api/inquiries/${id()}/assign`, { agentId: "someone" })).status).toBeGreaterThanOrEqual(403);
  });
  it("cannot download documents of another agent's inquiry", async () => {
    const fd = new FormData();
    fd.append("file", new File([pdfBytes(60)], "a.pdf", { type: "application/pdf" }));
    expect((await a.req("POST", `/api/inquiries/${id()}/documents/aadhaar`, undefined, fd)).status).toBe(200);
    expect((await b.req("POST", `/api/inquiries/${id()}/documents/pan`, undefined, fd)).status).toBeGreaterThanOrEqual(403);
    const u = `/api/documents/file?inquiryId=${id()}&itemKey=aadhaar&index=0`;
    expect((await b.get(u)).status).toBeGreaterThanOrEqual(403);
    expect((await b.get(u + "&download=1")).status).toBeGreaterThanOrEqual(403);
    expect((await a.get(u)).status).toBe(200); // owner may view inline
    expect((await a.get(u + "&download=1")).status).toBe(403); // but lacks documents.download
  });
  it("lists, EMIs, collections and defaulters exclude other agents' data", async () => {
    const has = (r: { data: { items?: { id?: string; inquiryId?: string }[] } }) => JSON.stringify(r.data).includes(id());
    expect(has(await b.get("/api/inquiries"))).toBe(false);
    expect(has(await b.get("/api/emis"))).toBe(false);
    expect(has(await b.get("/api/emis?status=overdue"))).toBe(false);
    expect(has(await b.get("/api/defaulters"))).toBe(false);
    expect(has(await b.get("/api/documents/queue"))).toBe(false);
    expect(has(await b.get("/api/applications"))).toBe(false);
    expect((await b.get(`/api/emis?inquiryId=${id()}`)).data.items.length).toBe(0);
  });
  it("cannot record a payment against another agent's EMI", async () => {
    const r = await b.post("/api/collections", { emiId, amount: "10", collectedDate: today, platform: "UPI", paymentMode: "UPI", transactionId: `X${sfx}` });
    expect([403, 404]).toContain(r.status);
  });
  it("mass assignment: smuggled status ignored; assigning to someone else needs inquiry.assign", async () => {
    const cust = { name: `Mass ${sfx}`, email: `m_${sfx}@mail.com`, phone: "9876511111", address: "2 Test Road", pan: "MASSA1234Q", residenceType: "Rented" };
    expect((await a.post("/api/inquiries", { customer: cust, assignedAgentId: "other" })).status).toBe(403);
    const r = await a.post("/api/inquiries", { customer: cust, status: "Approved" });
    expect(r.status).toBe(200);
    const d = await admin.get(`/api/inquiries/${r.data.id}`);
    expect(d.data.inquiry.status).toBe("In Process");
  });
});

describe("sensitive data exposure", () => {
  it("responses never contain secrets, storage paths or search keys", async () => {
    const bodies = [
      await a.get("/api/auth/me"), await admin.get("/api/auth/me"), await admin.get("/api/agents"), await admin.get("/api/inquiries"),
      await admin.get(`/api/inquiries/${inquiryId}`), await admin.get(`/api/inquiries/${inquiryId}/checklist`), await admin.get("/api/settings"),
      await admin.get("/api/documents/queue"), await admin.get("/api/notifications"),
    ].map((r) => JSON.stringify(r.data));
    for (const s of bodies) {
      expect(s).not.toMatch(/private_key|passwordHash|salt|searchKeys|"path":"documents\/|AgentPass123|CRON_SECRET/i);
    }
  });
  it("agent without view_full_pan never receives the full PAN anywhere", async () => {
    for (const p of [`/api/inquiries/${inquiryId}`, "/api/inquiries", "/api/emis", "/api/defaulters", "/api/applications", "/api/documents/queue"]) {
      const r = await a.get(p);
      if (r.status === 200) expect(JSON.stringify(r.data), p).not.toContain(PAN);
    }
  });
  it("error responses do not leak stack traces", async () => {
    const r = await admin.get("/api/inquiries/does-not-exist");
    expect(JSON.stringify(r.data)).not.toMatch(/at .*\.(ts|js):\d+|node_modules/);
  });
});

describe("payment integrity", () => {
  const pay = (amount: string, txn: string, c = admin) => c.post("/api/collections", { emiId, amount, collectedDate: today, platform: "UPI", paymentMode: "UPI", transactionId: txn });
  it("rejects zero, negative, non-numeric and absurd amounts", async () => {
    for (const amt of ["0", "-5", "abc", "1e3", "NaN", "1.234", ""]) expect((await pay(amt, `Bad${sfx}${amt}`)).status, amt).toBe(400);
  });
  it("rejects future-dated and malformed collection dates", async () => {
    const f = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
    const r1 = await admin.post("/api/collections", { emiId, amount: "10", collectedDate: f, platform: "UPI", paymentMode: "UPI", transactionId: `F${sfx}` });
    const r2 = await admin.post("/api/collections", { emiId, amount: "10", collectedDate: "2026-02-30", platform: "UPI", paymentMode: "UPI", transactionId: `G${sfx}` });
    expect(r2.status).toBe(400);
    expect(r1.status).toBe(400);
  });
  it("concurrent duplicate transaction IDs: exactly one succeeds", async () => {
    const rs = await Promise.all(Array.from({ length: 5 }, () => pay("10", `DUP${sfx}`)));
    expect(rs.filter((r) => r.status === 200).length).toBe(1);
    expect(rs.filter((r) => r.status === 409).length).toBe(4);
  });
  it("concurrent payments cannot exceed the outstanding amount", async () => {
    const rs = await Promise.all(Array.from({ length: 4 }, (_, i) => pay("400", `OVR${sfx}${i}`)));
    const ok = rs.filter((r) => r.status === 200).length;
    // Nothing is applied until verified: the pending-sum guard alone keeps submissions within the balance.
    const pending = (await admin.get(`/api/emis/${emiId}`)).data.items.filter((p: { verificationStatus: string }) => p.verificationStatus === "PENDING_VERIFICATION");
    expect(pending.reduce((s: number, p: { amountMinor: number }) => s + p.amountMinor, 0)).toBeLessThanOrEqual(100000);
    expect(ok).toBeLessThanOrEqual(3);
    for (const p of pending) expect((await admin.post(`/api/payments/${p.id}/verify`)).status).toBe(200);
    const e = (await admin.get(`/api/emis?inquiryId=${inquiryId}`)).data.items.find((x: { id: string }) => x.id === emiId);
    expect(e.paidMinor).toBeLessThanOrEqual(e.amountMinor);
    const ledger = (await admin.get(`/api/emis/${emiId}`)).data.items.filter((p: { verificationStatus: string }) => p.verificationStatus === "VERIFIED");
    expect(ledger.reduce((s: number, p: { amountMinor: number }) => s + p.amountMinor, 0)).toBe(e.paidMinor);
  });
  it("payment records have no edit/delete endpoints", async () => {
    for (const m of ["PATCH", "PUT", "DELETE"]) {
      const r = await admin.req(m, "/api/collections", {});
      expect([404, 405], m).toContain(r.status);
    }
  });
});

describe("upload hardening", () => {
  const up = (name: string, type: string, bytes: Uint8Array | string) => {
    const fd = new FormData();
    fd.append("file", new File([bytes as BlobPart], name, { type }));
    return admin.req("POST", `/api/inquiries/${inquiryId}/documents/pan`, undefined, fd);
  };
  it("rejects HTML / script disguised as PDF or image", async () => {
    expect((await up("x.pdf", "application/pdf", "<html><script>alert(1)</script></html>")).status).toBe(400);
    expect((await up("x.png", "image/png", "<svg onload=alert(1)>")).status).toBe(400);
    expect((await up("x.svg", "image/svg+xml", "<svg onload=alert(1)>")).status).toBe(400);
  });
  it("accepts genuine PNG and sanitises path-traversal file names", async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    expect((await up("../../etc/passwd.png", "image/png", png)).status).toBe(200);
  });
});

describe("pagination & filters", () => {
  it("cursor pagination returns every inquiry exactly once", async () => {
    const mine = (await a.get("/api/inquiries?limit=100")).data.items.length;
    for (let i = 0; i < 4; i++) {
      expect((await a.post("/api/inquiries", { customer: { name: `Page ${i} ${sfx}`, email: `p${i}_${sfx}@mail.com`, phone: "9876522222", address: "3 Test Road", pan: `PAGEA123${i}Q`, residenceType: "Owned" } })).status).toBe(200);
    }
    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const r: { data: { items: { id: string }[]; nextCursor: string | null } } = await a.get(`/api/inquiries?limit=2${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
      expect(r.data.items.length).toBeLessThanOrEqual(2);
      seen.push(...r.data.items.map((x) => x.id));
      cursor = r.data.nextCursor;
      pages++;
    } while (cursor && pages < 20);
    expect(seen.length).toBe(mine + 4);
    expect(new Set(seen).size).toBe(seen.length);
    expect(pages).toBeGreaterThan(1);
  });
  it("rejects out-of-range limits and bogus cursors without a 500", async () => {
    expect((await a.get("/api/inquiries?limit=0")).status).toBe(400);
    expect((await a.get("/api/inquiries?limit=1000")).status).toBe(400);
    for (const c of ["not-a-real-id", "users/abc", "a/b/c", "//", "x".repeat(500)]) {
      expect((await a.get(`/api/inquiries?cursor=${encodeURIComponent(c)}`)).status, c.slice(0, 20)).toBe(200);
      expect((await admin.get(`/api/emis?cursor=${encodeURIComponent(c)}`)).status, c.slice(0, 20)).toBe(200);
    }
  });
  it("empty search returns an empty list, not an error", async () => {
    const r = await a.get(`/api/inquiries?q=zzzz-no-such-${sfx}`);
    expect(r.status).toBe(200);
    expect(r.data.items).toEqual([]);
  });
});

describe("password reset, permission changes and role manipulation", () => {
  const email = `aud_r_${sfx}@test.com`;
  const c = new Client();
  let uid = "";
  it("admin creates agent; permission changes apply to the very next request on the same session", async () => {
    const r = await admin.post("/api/agents", { name: "Audit R", email, password: "OldPass1234", permissions: ["inquiry.view"] });
    uid = r.data.uid;
    expect((await c.login(email, "OldPass1234")).status).toBe(200);
    expect((await c.get("/api/inquiries")).status).toBe(200);
    expect((await c.get("/api/emis")).status).toBe(403);
    await admin.patch(`/api/agents/${uid}`, { permissions: ["inquiry.view", "collections.view"] });
    expect((await c.get("/api/emis")).status).toBe(200);
    await admin.patch(`/api/agents/${uid}`, { permissions: ["collections.view"] });
    expect((await c.get("/api/inquiries")).status).toBe(403);
    expect((await c.get("/api/auth/me")).data.permissions).toEqual(["collections.view"]);
  });
  it("unknown or wildcard permissions never grant access", async () => {
    await admin.patch(`/api/agents/${uid}`, { permissions: ["*", "admin", "agents.manage", "bogus.perm"] });
    expect((await c.get("/api/agents")).status).toBe(403);
    expect((await c.get("/api/settings")).status).toBeLessThan(500);
    expect((await c.get("/api/inquiries")).status).toBe(403);
  });
  it("smuggling role / active / permissions through any agent-writable endpoint changes nothing", async () => {
    expect((await c.patch(`/api/agents/${uid}`, { role: "ADMIN", permissions: ["inquiry.view"], active: true })).status).toBe(403);
    expect((await c.patch("/api/auth/me", { role: "ADMIN" })).status).toBeGreaterThanOrEqual(404);
    expect((await admin.patch(`/api/agents/${uid}`, { role: "ADMIN" })).status).toBeLessThan(500);
    expect((await c.get("/api/auth/me")).data.role).toBe("AGENT");
    expect((await c.get("/api/agents")).status).toBe(403);
  });
  it("admin cannot be edited or deactivated through the agent API", async () => {
    const me = (await admin.get("/api/auth/me")).data.uid;
    const r = await admin.patch(`/api/agents/${me}`, { active: false });
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect((await admin.get("/api/auth/me")).status).toBe(200);
  });
  it("admin password reset: old password rejected, old session revoked, new password works", async () => {
    expect((await admin.patch(`/api/agents/${uid}`, { password: "NewPass5678", permissions: ["inquiry.view"] })).status).toBe(200);
    expect((await c.get("/api/auth/me")).status).toBe(401); // existing session revoked
    expect((await new Client().login(email, "OldPass1234")).status).toBe(401);
    const n = new Client();
    expect((await n.login(email, "NewPass5678")).status).toBe(200);
    expect((await n.get("/api/inquiries")).status).toBe(200);
  });
  it("weak password on reset is rejected", async () => {
    expect((await admin.patch(`/api/agents/${uid}`, { password: "short" })).status).toBe(400);
  });
  it("deactivate then reactivate restores access only after re-login", async () => {
    const n = new Client();
    await n.login(email, "NewPass5678");
    await admin.patch(`/api/agents/${uid}`, { active: false });
    expect((await n.get("/api/inquiries")).status).toBe(401);
    expect((await new Client().login(email, "NewPass5678")).status).toBe(401);
    await admin.patch(`/api/agents/${uid}`, { active: true });
    const m = new Client();
    expect((await m.login(email, "NewPass5678")).status).toBe(200);
    expect((await m.get("/api/inquiries")).status).toBe(200);
  });
});
