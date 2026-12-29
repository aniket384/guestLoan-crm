/** Regression tests for the production-hardening phase. Run against the emulators only (they delete and rewrite data). */
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { beforeAll, describe, expect, it } from "vitest";
import { ADMIN, BASE, Client, pdfBytes, uniq } from "./helpers";
import { payAndVerify } from "./pay-helpers";
import { db } from "../../src/lib/firebase/admin";
import { runAuditRetention } from "../../src/lib/services/audit-retention";

if (process.env.REAL_FIREBASE_API_KEY) throw new Error("hardening tests are destructive: run them on the emulators only");

const sfx = uniq();
const admin = new Client();
const PASS = "AgentPass123";
const sid = (cookie: string) => createHash("sha256").update(cookie.split("=")[1]).digest("hex");
const octet = () => `${1 + Math.floor(Math.random() * 220)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${1 + Math.floor(Math.random() * 250)}`;

async function login(email: string, password: string, ip = octet()) {
  const res = await fetch(`${BASE}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip }, body: JSON.stringify({ email, password }) });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body, retryAfter: res.headers.get("retry-after"), setCookie: res.headers.get("set-cookie") ?? "", cookie: (res.headers.get("set-cookie") ?? "").split(";")[0], ip };
}
async function newAgent(tag: string, permissions = ["inquiry.view"]) {
  const email = `h_${tag}_${sfx}@test.com`;
  const r = await admin.post("/api/agents", { name: `Hard ${tag}`, email, password: PASS, permissions });
  expect(r.status).toBe(200);
  return { email, uid: r.data.uid as string };
}
const withCookie = (cookie: string) => { const c = new Client(); c.cookie = cookie; return c; };

beforeAll(async () => {
  expect((await admin.login(ADMIN.email, ADMIN.password)).status).toBe(200);
});

describe("server-side sessions", () => {
  let a: { email: string; uid: string };
  beforeAll(async () => { a = await newAgent("sess"); });

  it("login issues an opaque cookie: HttpOnly, Secure, SameSite=Lax, 5 day max-age, not a Firebase JWT", async () => {
    const r = await login(a.email, PASS);
    expect(r.status).toBe(200);
    const sc = r.setCookie.toLowerCase();
    expect(sc).toContain("httponly");
    expect(sc).toContain("secure");
    expect(sc).toContain("samesite=lax");
    expect(sc).toMatch(/max-age=432000/);
    const token = r.cookie.split("=")[1];
    expect(token.split(".").length).toBe(1); // a JWT has 3 dot-separated parts
    expect(token.length).toBeGreaterThanOrEqual(40);
  });
  it("only a hash of the token is stored; the stored document never contains the cookie value", async () => {
    const r = await login(a.email, PASS);
    const token = r.cookie.split("=")[1];
    expect((await db().collection("sessions").doc(token).get()).exists).toBe(false);
    const snap = await db().collection("sessions").doc(sid(r.cookie)).get();
    expect(snap.exists).toBe(true);
    expect(JSON.stringify(snap.data())).not.toContain(token);
    expect(snap.data()).toMatchObject({ uid: a.uid, revokedAt: null });
  });
  it("logout revokes the session on the server: a copied cookie stops working immediately", async () => {
    const r = await login(a.email, PASS);
    const copy = r.cookie; // an attacker's copy of the cookie
    expect((await withCookie(copy).get("/api/auth/me")).status).toBe(200);
    const out = await fetch(`${BASE}/api/auth/logout`, { method: "POST", headers: { cookie: r.cookie } });
    expect(out.status).toBe(200);
    expect(out.headers.get("set-cookie")?.toLowerCase()).toMatch(/max-age=0/);
    expect((await withCookie(copy).get("/api/auth/me")).status).toBe(401);
    expect((await withCookie(copy).get("/api/inquiries")).status).toBe(401);
    expect((await db().collection("sessions").doc(sid(copy)).get()).data()?.revokedAt).toBeTruthy();
  });
  it("logout is idempotent and safe without a cookie", async () => {
    expect((await fetch(`${BASE}/api/auth/logout`, { method: "POST" })).status).toBe(200);
    expect((await fetch(`${BASE}/api/auth/logout`, { method: "POST", headers: { cookie: "__crm_session=" + "z".repeat(43) } })).status).toBe(200);
  });
  it("logging out one device does not end the user's other sessions", async () => {
    const s1 = await login(a.email, PASS);
    const s2 = await login(a.email, PASS);
    expect(s1.cookie).not.toBe(s2.cookie);
    await fetch(`${BASE}/api/auth/logout`, { method: "POST", headers: { cookie: s1.cookie } });
    expect((await withCookie(s1.cookie).get("/api/auth/me")).status).toBe(401);
    expect((await withCookie(s2.cookie).get("/api/auth/me")).status).toBe(200);
  });
  it("expired sessions are rejected", async () => {
    const r = await login(a.email, PASS);
    expect((await withCookie(r.cookie).get("/api/auth/me")).status).toBe(200);
    await db().collection("sessions").doc(sid(r.cookie)).update({ expiresAtMs: Date.now() - 1000 });
    expect((await withCookie(r.cookie).get("/api/auth/me")).status).toBe(401);
  });
  it("admin 'sign out everywhere' revokes all of the agent's sessions at once; others are untouched", async () => {
    const b = await newAgent("other");
    const s1 = await login(a.email, PASS);
    const s2 = await login(a.email, PASS);
    const o = await login(b.email, PASS);
    expect((await admin.del(`/api/agents/${a.uid}/sessions`)).status).toBe(200);
    expect((await withCookie(s1.cookie).get("/api/auth/me")).status).toBe(401);
    expect((await withCookie(s2.cookie).get("/api/auth/me")).status).toBe(401);
    expect((await withCookie(o.cookie).get("/api/auth/me")).status).toBe(200);
    const again = await login(a.email, PASS); // the user can sign in again afterwards
    expect(again.status).toBe(200);
    expect((await withCookie(again.cookie).get("/api/auth/me")).status).toBe(200);
  });
  it("only an admin can revoke sessions, and only for agents", async () => {
    const s = await login(a.email, PASS);
    const agent = withCookie(s.cookie);
    expect((await agent.del(`/api/agents/${a.uid}/sessions`)).status).toBe(403);
    expect((await new Client().del(`/api/agents/${a.uid}/sessions`)).status).toBe(401);
    const me = (await admin.get("/api/auth/me")).data.uid;
    expect((await admin.del(`/api/agents/${me}/sessions`)).status).toBe(400);
    expect((await admin.del("/api/agents/does-not-exist/sessions")).status).toBe(404);
  });
  it("password reset and deactivation revoke sessions and are audited", async () => {
    const b = await newAgent("reset");
    const s = await login(b.email, PASS);
    await admin.patch(`/api/agents/${b.uid}`, { password: "BrandNew1234" });
    expect((await withCookie(s.cookie).get("/api/auth/me")).status).toBe(401);
    const s2 = await login(b.email, "BrandNew1234");
    expect(s2.status).toBe(200);
    await admin.patch(`/api/agents/${b.uid}`, { active: false });
    expect((await withCookie(s2.cookie).get("/api/auth/me")).status).toBe(401);
    const logs = await db().collection("auditLogs").where("entityId", "==", b.uid).get();
    expect(logs.docs.filter((d) => d.data().action === "auth.sessions_revoked").length).toBe(2);
  });
  it("sign-in and sign-out are written to the audit log", async () => {
    const b = await newAgent("audit");
    const s = await login(b.email, PASS);
    await fetch(`${BASE}/api/auth/logout`, { method: "POST", headers: { cookie: s.cookie } });
    const actions = (await db().collection("auditLogs").where("actorId", "==", b.uid).get()).docs.map((d) => d.data().action);
    expect(actions).toEqual(expect.arrayContaining(["auth.login", "auth.logout"]));
  });
  it("a valid-looking but unknown token, and a token with another user's hash, are rejected", async () => {
    expect((await withCookie("__crm_session=" + "A".repeat(43)).get("/api/auth/me")).status).toBe(401);
    const s = await login(a.email, PASS);
    const forged = s.cookie.slice(0, -1) + (s.cookie.endsWith("A") ? "B" : "A");
    expect((await withCookie(forged).get("/api/auth/me")).status).toBe(401);
  });
  it("sessions and rate-limit collections are unreachable from the browser", async () => {
    const REST = `${process.env.FIRESTORE_EMULATOR_URL ?? "http://127.0.0.1:8080"}/v1/projects/demo-loan-crm/databases/(default)/documents`;
    for (const c of ["sessions", "rateLimits"]) expect([401, 403]).toContain((await fetch(`${REST}/${c}`)).status);
  });
});

describe("login rate limiting", () => {
  it("5 wrong passwords then HTTP 429 with Retry-After; the correct password is also refused while locked", async () => {
    const u = await newAgent("rl1");
    const ip = octet();
    for (let i = 0; i < 5; i++) expect((await login(u.email, "wrong-pass-" + i, ip)).status).toBe(401);
    const blocked = await login(u.email, "wrong-again", ip);
    expect(blocked.status).toBe(429);
    expect(Number(blocked.retryAfter)).toBeGreaterThan(0);
    expect(Number(blocked.retryAfter)).toBeLessThanOrEqual(10);
    expect((await login(u.email, PASS, ip)).status).toBe(429);
  });
  it("does not reveal whether an account exists: unknown and known emails behave identically", async () => {
    const known = await newAgent("rl2");
    const unknown = `nobody_${sfx}@test.com`;
    const ipK = octet(), ipU = octet();
    const k: Awaited<ReturnType<typeof login>>[] = [], n: Awaited<ReturnType<typeof login>>[] = [];
    for (let i = 0; i < 6; i++) { k.push(await login(known.email, "bad" + i, ipK)); n.push(await login(unknown, "bad" + i, ipU)); }
    expect(k.map((x) => x.status)).toEqual([401, 401, 401, 401, 401, 429]);
    expect(n.map((x) => x.status)).toEqual(k.map((x) => x.status));
    expect(n[0].body).toEqual(k[0].body);
    expect(n[5].body).toEqual(k[5].body);
    expect(k[0].body.error).toBe("Invalid email or password");
  });
  it("a lock is not permanent: it ends when the window ends", async () => {
    const u = await newAgent("rl3");
    const ip = octet();
    for (let i = 0; i < 6; i++) await login(u.email, "bad" + i, ip);
    expect((await login(u.email, PASS, ip)).status).toBe(429);
    await new Promise((r) => setTimeout(r, 11_000)); // LOGIN_WINDOW_SECONDS=10 for the test server
    expect((await login(u.email, PASS, ip)).status).toBe(200);
  }, 30_000);
  it("an attacker cannot lock a real user out from the user's own network (counted per email+IP)", async () => {
    const u = await newAgent("rl4");
    const attackerIp = octet();
    for (let i = 0; i < 6; i++) await login(u.email, "bad" + i, attackerIp);
    expect((await login(u.email, "bad", attackerIp)).status).toBe(429);
    const real = await login(u.email, PASS, octet());
    expect(real.status).toBe(200);
  });
  it("another account from the same IP is not locked by the pair limit", async () => {
    const u1 = await newAgent("rl5a"), u2 = await newAgent("rl5b");
    const ip = octet();
    for (let i = 0; i < 6; i++) await login(u1.email, "bad" + i, ip);
    expect((await login(u2.email, PASS, ip)).status).toBe(200);
  });
  it("a successful login clears the failure count for that email+IP", async () => {
    const u = await newAgent("rl6");
    const ip = octet();
    for (let i = 0; i < 4; i++) expect((await login(u.email, "bad" + i, ip)).status).toBe(401);
    expect((await login(u.email, PASS, ip)).status).toBe(200);
    for (let i = 0; i < 4; i++) expect((await login(u.email, "bad" + i, ip)).status).toBe(401);
    expect((await login(u.email, PASS, ip)).status).toBe(200);
  });
  it("email matching is case-insensitive for the limiter", async () => {
    const u = await newAgent("rl7");
    const ip = octet();
    for (let i = 0; i < 5; i++) await login(i % 2 ? u.email.toUpperCase() : u.email, "bad" + i, ip);
    expect((await login(u.email, "bad", ip)).status).toBe(429);
  });
  it("counters live in Firestore (shared by all instances) and store only hashes", async () => {
    const u = await newAgent("rl8");
    const ip = octet();
    for (let i = 0; i < 2; i++) await login(u.email, "bad" + i, ip);
    const snap = await db().collection("rateLimits").get();
    expect(snap.size).toBeGreaterThan(0);
    const blob = JSON.stringify(snap.docs.map((d) => [d.id, d.data()]));
    expect(blob).not.toContain(u.email);
    expect(blob).not.toContain(ip);
    expect(snap.docs.every((d) => /^[0-9a-f]{64}$/.test(d.id))).toBe(true);
  });
  it("malformed requests are rejected without consuming attempts; only POST is allowed", async () => {
    const ip = octet();
    const bad = await fetch(`${BASE}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip }, body: "{nope" });
    expect(bad.status).toBe(400);
    expect((await fetch(`${BASE}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip }, body: JSON.stringify({ email: "not-an-email", password: "x" }) })).status).toBe(400);
    expect((await fetch(`${BASE}/api/auth/login`)).status).toBe(405);
  });
  it("a deactivated account cannot be told apart from a wrong password", async () => {
    const u = await newAgent("rl9");
    await admin.patch(`/api/agents/${u.uid}`, { active: false });
    const wrong = await login(u.email, "totally-wrong");
    expect(wrong.status).toBe(401);
    expect(wrong.body.error).toBe("Invalid email or password");
  });
});

describe("pagination metadata on every capped list", () => {
  const agent = new Client();
  let agentUid = "";
  const mk = (i: number) => ({ customer: { name: `Page ${i} ${sfx}`, email: `pg${i}_${sfx}@mail.com`, phone: "9876500001", address: "9 Test Road", pan: `PGAGE123${i}Z`, residenceType: "Owned" } });
  const ids: string[] = [];
  beforeAll(async () => {
    const a = await newAgent("pg", ["inquiry.view", "inquiry.create", "documents.view", "application.view", "collections.view", "collections.manage_emi", "collections.record_payment", "collections.manage_fees", "sales.view", "disbursement.view"]);
    agentUid = a.uid;
    expect((await agent.login(a.email, PASS)).status).toBe(200);
    for (let i = 0; i < 5; i++) {
      const r = await agent.post("/api/inquiries", mk(i));
      expect(r.status).toBe(200);
      ids.push(r.data.id);
    }
  });
  const walk = async (url: string, key = "items", step = 2) => {
    const seen: string[] = [];
    let meta: Record<string, unknown> = {};
    for (let off = 0; off < 100; off += step) {
      const r = await agent.get(`${url}${url.includes("?") ? "&" : "?"}limit=${step}&offset=${off}`);
      expect(r.status, url).toBe(200);
      meta = r.data.meta;
      expect(r.data[key].length, url).toBeLessThanOrEqual(step);
      seen.push(...r.data[key].map((x: { id?: string; customerId?: string }) => x.id ?? x.customerId));
      if (!meta.hasMore) break;
    }
    return { seen, meta };
  };
  it("applications: metadata, offset paging, every record exactly once", async () => {
    const first = await agent.get("/api/applications?limit=2");
    expect(first.data.meta).toMatchObject({ returned: 2, limit: 2, offset: 0, hasMore: true, incomplete: false });
    expect(first.data.meta.matched).toBeGreaterThanOrEqual(5);
    const { seen, meta } = await walk("/api/applications");
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen.length).toBe(meta.matched);
    for (const id of ids) expect(seen).toContain(id);
  });
  it("document queue: metadata present and consistent", async () => {
    const r = await agent.get("/api/documents/queue?filter=all&limit=1");
    expect(r.status).toBe(200);
    expect(r.data.meta).toMatchObject({ limit: 1, offset: 0, incomplete: false });
    expect(r.data.meta.matched).toBeGreaterThanOrEqual(r.data.items.length);
  });
  it("mail queue: metadata present and paging works across approved applications", async () => {
    for (const id of ids.slice(0, 3)) expect((await admin.post(`/api/inquiries/${id}/status`, { status: "Approved" })).status).toBe(200);
    const { seen, meta } = await walk("/api/mail/disbursement", "items", 2);
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen.length).toBe(meta.matched);
    for (const id of ids.slice(0, 3)) expect(seen).toContain(id);
  });
  it("defaulters: one row per customer, paged with metadata", async () => {
    const past = new Date(Date.now() - 12 * 86400000).toISOString().slice(0, 10);
    for (const id of ids.slice(0, 3)) expect((await admin.post("/api/emis", { inquiryId: id, dueDate: past, amount: "1500" })).status).toBe(200);
    const { seen, meta } = await walk("/api/defaulters", "items", 2);
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen.length).toBe(meta.matched);
    expect(seen.length).toBeGreaterThanOrEqual(3);
  });
  it("fee updates: metadata present and paging works", async () => {
    const created: string[] = [];
    for (let i = 0; i < 3; i++) {
      const r = await admin.post("/api/fee-updates", { title: `Fee ${i} ${sfx}`, dueDate: new Date(Date.now() + (i + 5) * 86400000).toISOString().slice(0, 10) });
      expect(r.status).toBe(200);
      created.push(r.data.id);
    }
    const { seen, meta } = await walk("/api/fee-updates", "items", 2);
    expect(seen.length).toBe(meta.matched);
    for (const id of created) expect(seen).toContain(id);
    for (const id of created) await admin.del(`/api/fee-updates/${id}`);
  });
  it("daily sales: totals cover ALL rows even when the page is small; list is paged", async () => {
    const full = await agent.get("/api/daily-sales?limit=1000");
    const small = await agent.get("/api/daily-sales?limit=1");
    expect(small.data.items.length).toBe(1);
    expect(small.data.total).toBe(full.data.total);
    expect(small.data.meta).toMatchObject({ matched: full.data.total, returned: 1, hasMore: true, incomplete: false });
    expect(small.data.total).toBeGreaterThanOrEqual(5);
    const off = await agent.get("/api/daily-sales?limit=1&offset=1");
    expect(off.data.items[0].id).not.toBe(small.data.items[0].id);
  });
  it("daily collections: totals cover all payments; transactions are paged", async () => {
    const e = (await admin.get(`/api/emis?inquiryId=${ids[0]}`)).data.items[0].id;
    const today = new Date().toISOString().slice(0, 10);
    for (let i = 0; i < 3; i++) expect((await payAndVerify(agent, admin, { emiId: e, amount: "100", collectedDate: today, platform: "UPI", paymentMode: "UPI", transactionId: `PG${sfx}${i}` })).status).toBe(200);
    const small = await agent.get("/api/daily-collections?limit=1");
    expect(small.data.transactions.length).toBe(1);
    expect(small.data.count).toBe(3);
    expect(small.data.totalMinor).toBe(30000);
    expect(small.data.meta).toMatchObject({ matched: 3, returned: 1, hasMore: true, incomplete: false });
  });
  it("CSV export contains every row regardless of page size and is not flagged incomplete", async () => {
    const r = await fetch(`${BASE}/api/daily-collections/export`, { headers: { cookie: admin.cookie } });
    expect(r.status).toBe(200);
    expect(r.headers.get("x-export-incomplete")).toBeNull();
    const text = await r.text();
    expect(text).toContain(`PG${sfx}0`);
    expect(text).toContain(`PG${sfx}2`);
    const s = await fetch(`${BASE}/api/daily-sales/export`, { headers: { cookie: admin.cookie } });
    const rows = (await s.text()).trim().split("\n").length - 1;
    const total = (await admin.get("/api/daily-sales?limit=1")).data.meta.matched;
    expect(rows).toBe(total);
  });
  it("inquiry search pages through all matches (no silent 20-row cut-off)", async () => {
    const first = await agent.get(`/api/inquiries?q=${encodeURIComponent("page")}&limit=2`);
    expect(first.status).toBe(200);
    const got = new Set<string>(first.data.items.map((i: { id: string }) => i.id));
    let cursor: string | null = first.data.nextCursor;
    let guard = 0;
    while (cursor && guard++ < 20) {
      const r: { data: { items: { id: string }[]; nextCursor: string | null } } = await agent.get(`/api/inquiries?q=page&limit=2&cursor=${encodeURIComponent(cursor)}`);
      r.data.items.forEach((i) => got.add(i.id));
      cursor = r.data.nextCursor;
    }
    for (const id of ids) expect(got.has(id), id).toBe(true);
  });
  it("rejects out-of-range paging parameters on every list", async () => {
    for (const p of ["/api/applications", "/api/documents/queue", "/api/mail/disbursement", "/api/defaulters", "/api/fee-updates", "/api/daily-sales", "/api/daily-collections"]) {
      expect((await agent.get(`${p}?limit=0`)).status, p).toBe(400);
      expect((await agent.get(`${p}?limit=1001`)).status, p).toBe(400);
      expect((await agent.get(`${p}?offset=-1`)).status, p).toBe(400);
    }
  });
  it("'mark all notifications read' marks every unread notification, not just the first batch", async () => {
    // Generation is throttled globally for 5 minutes, so other suites may have consumed the window: force it.
    expect((await fetch(`${BASE}/api/cron/notifications`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET ?? "test-cron-secret"}` } })).status).toBe(200);
    const before = await agent.get("/api/notifications");
    expect(before.status).toBe(200);
    expect(before.data.unread).toBeGreaterThan(0); // overdue EMIs created above notify the assigned agent
    expect((await agent.post("/api/notifications", { ids: "all" })).status).toBe(200);
    expect((await agent.get("/api/notifications")).data.unread).toBe(0);
    void agentUid;
  });
});

describe("audit-log retention", () => {
  const tag = `ret_${sfx}`;
  const NOW = new Date(); // records are dated relative to now, so no other (fresh) audit record is ever eligible
  const ago = (d: number) => new Date(NOW.getTime() - d * 86400000).toISOString();
  const col = () => db().collection("auditLogs");
  const mk = async (id: string, action: string, daysAgo: number) => col().doc(`${tag}_${id}`).set({ action, createdAt: ago(daysAgo), entityType: tag, actorId: "t", actorName: "t", actorRole: "ADMIN", summary: id });
  const exists = async (id: string) => (await col().doc(`${tag}_${id}`).get()).exists;
  beforeAll(async () => {
    await mk("old_plain", "inquiry.update", 800);
    await mk("mid_plain", "inquiry.update", 400);
    await mk("recent_plain", "inquiry.update", 10);
    await mk("old_fin", "collection.record", 800);
    await mk("ancient_fin", "collection.record", 3000);
    await mk("old_sec", "auth.login", 900);
    await mk("recent_fin", "collection.record", 5);
    await mk("ancient_sec", "agent.permissions", 4000);
    await mk("floor_plain", "inquiry.update", 50);
  });
  it("dry run reports what would be deleted and deletes nothing", async () => {
    const r = await runAuditRetention({ now: NOW });
    expect(r.dryRun).toBe(true);
    expect(r.deleted).toBe(0);
    expect(r.eligible).toBe(3); // old_plain, ancient_fin, ancient_sec
    expect(r.keptProtected).toBe(2); // old_fin, old_sec
    for (const id of ["old_plain", "old_fin", "ancient_fin", "old_sec", "recent_fin", "ancient_sec"]) expect(await exists(id), id).toBe(true);
  });
  it("execute removes only expired records: recent, mid-age and protected-within-period records stay", async () => {
    const r = await runAuditRetention({ now: NOW, execute: true });
    expect(r.deleted).toBe(3);
    expect(await exists("old_plain")).toBe(false);
    expect(await exists("ancient_fin")).toBe(false);
    expect(await exists("ancient_sec")).toBe(false);
    for (const id of ["mid_plain", "recent_plain", "old_fin", "old_sec", "recent_fin", "floor_plain"]) expect(await exists(id), id).toBe(true);
  });
  it("is idempotent and records its own run", async () => {
    const again = await runAuditRetention({ now: NOW, execute: true });
    expect(again.deleted).toBe(0);
    expect(again.eligible).toBe(0);
    const log = await col().where("action", "==", "audit.retention").get();
    expect(log.size).toBe(1);
  });
  it("a configuration below the floors can never remove recent or protected-within-a-year records", async () => {
    await mk("f_plain50", "inquiry.update", 50);
    await mk("f_plain200", "inquiry.update", 200);
    await mk("f_fin200", "collection.record", 200);
    await mk("f_fin400", "collection.record", 400);
    const r = await runAuditRetention({ now: NOW, execute: true, env: { AUDIT_RETENTION_DAYS: "1", AUDIT_RETENTION_PROTECTED_DAYS: "1" } });
    expect(r.generalDays).toBe(90);
    expect(r.protectedDays).toBe(365);
    expect(await exists("f_plain50")).toBe(true); // younger than the 90-day floor
    expect(await exists("f_plain200")).toBe(false); // ordinary and older than 90 days
    expect(await exists("f_fin200")).toBe(true); // protected: held at least 365 days
    expect(await exists("f_fin400")).toBe(false); // protected but older than the 365-day floor
    expect(await exists("recent_plain")).toBe(true);
    expect(await exists("recent_fin")).toBe(true);
  });
  it("custom retention: ordinary records expire on the ordinary schedule, protected ones on the protected schedule", async () => {
    await mk("c_plain400", "inquiry.update", 400);
    await mk("c_fin800", "collection.record", 800);
    await mk("c_sec900", "auth.login", 900);
    await mk("c_sec1100", "auth.login", 1100);
    await runAuditRetention({ now: NOW, execute: true, env: { AUDIT_RETENTION_DAYS: "365", AUDIT_RETENTION_PROTECTED_DAYS: "1000" } });
    expect(await exists("c_plain400")).toBe(false); // 400 > 365
    expect(await exists("c_fin800")).toBe(true); // protected, 800 < 1000
    expect(await exists("c_sec900")).toBe(true);
    expect(await exists("c_sec1100")).toBe(false); // protected, 1100 > 1000
  });
  it("financial records are never touched by the sweep", async () => {
    const before = (await db().collection("paymentRecords").count().get()).data().count;
    const c = (await db().collection("collections").count().get()).data().count;
    await runAuditRetention({ now: NOW, execute: true });
    expect((await db().collection("paymentRecords").count().get()).data().count).toBe(before);
    expect((await db().collection("collections").count().get()).data().count).toBe(c);
  });
  it("cron endpoint requires the secret and performs only a dry run unless explicitly enabled", async () => {
    expect((await fetch(`${BASE}/api/cron/audit-retention`)).status).toBe(401);
    expect((await fetch(`${BASE}/api/cron/audit-retention`, { headers: { authorization: "Bearer wrong" } })).status).toBe(401);
    const r = await fetch(`${BASE}/api/cron/audit-retention`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } });
    expect(r.status).toBe(200);
    expect((await r.json()).dryRun).toBe(true);
  });
  it("the CLI refuses to delete without an explicit project confirmation", () => {
    const run = (args: string[]) => spawnSync("npx", ["tsx", "--conditions=react-server", "scripts/audit-retention.ts", ...args], { encoding: "utf8", env: process.env, cwd: process.cwd() });
    const noConfirm = run(["--execute"]);
    expect(noConfirm.status).toBe(1);
    expect(noConfirm.stderr).toContain("Refusing to delete");
    const wrong = run(["--execute", "--confirm-project=some-other-project"]);
    expect(wrong.status).toBe(1);
    const dry = run([]);
    expect(dry.status).toBe(0);
    expect(dry.stdout).toContain("DRY RUN");
  }, 60_000);
});

describe("document upload limit for Cloud Run (10 MB, no 4.5 MB platform cap)", () => {
  it("accepts exactly 10 MB and rejects 10 MB + 1 byte with a clear error", async () => {
    const inq = await admin.post("/api/inquiries", { customer: { name: `Big ${sfx}`, email: `big_${sfx}@mail.com`, phone: "9876500002", address: "1 Big Road", pan: "BIGGG1234Z", residenceType: "Owned" } });
    const up = (size: number) => {
      const fd = new FormData();
      fd.append("file", new File([pdfBytes(size)], "big.pdf", { type: "application/pdf" }));
      return admin.req("POST", `/api/inquiries/${inq.data.id}/documents/aadhaar`, undefined, fd);
    };
    expect((await up(10 * 1024 * 1024)).status).toBe(200);
    const over = await up(10 * 1024 * 1024 + 1);
    expect(over.status).toBe(400);
    expect(JSON.stringify(over.data)).toMatch(/10 MB/);
    const dl = await admin.get(`/api/documents/file?inquiryId=${inq.data.id}&itemKey=aadhaar&index=0&download=1`);
    expect(dl.status).toBe(200);
  }, 120_000);
});

describe("permissions policy", () => {
  it("allows geolocation for the app's own origin (field visit GPS) but not microphone", async () => {
    const r = await fetch(`${process.env.API_BASE ?? "http://127.0.0.1:3100"}/login`);
    const pp = r.headers.get("permissions-policy") ?? "";
    expect(pp).toContain("geolocation=(self)");
    expect(pp).toContain("microphone=()");
  });
});
