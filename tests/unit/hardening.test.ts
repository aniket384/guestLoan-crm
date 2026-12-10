import { afterEach, describe, expect, it } from "vitest";
import { clientIp, limits } from "@/lib/auth/rate-limit";
import { isProtectedAction, MIN_PROTECTED_DAYS, MIN_RETENTION_DAYS, retentionConfig } from "@/lib/services/audit-retention";
import { pageOf, scanAll, SCAN_MAX } from "@/lib/services/paging";
import { buildCsp } from "@/proxy";

const req = (xff?: string) => new Request("http://x", { headers: xff ? { "x-forwarded-for": xff } : {} });

describe("client IP for rate limiting", () => {
  afterEach(() => { delete process.env.TRUSTED_PROXY_HOPS; });
  it("uses the entry appended by the trusted proxy, not a spoofed leading value", () => {
    expect(clientIp(req("6.6.6.6, 203.0.113.9"))).toBe("203.0.113.9");
    expect(clientIp(req("203.0.113.9"))).toBe("203.0.113.9");
  });
  it("honours extra trusted hops and falls back safely", () => {
    process.env.TRUSTED_PROXY_HOPS = "2";
    expect(clientIp(req("6.6.6.6, 203.0.113.9, 10.0.0.1"))).toBe("203.0.113.9");
    expect(clientIp(req())).toBe("unknown");
    expect(clientIp(req("1.1.1.1"))).toBe("unknown");
  });
  it("limit configuration ignores garbage and has safe defaults", () => {
    delete process.env.LOGIN_MAX_PER_EMAIL_IP;
    expect(limits().pair).toBe(5);
    process.env.LOGIN_MAX_PER_EMAIL_IP = "abc";
    expect(limits().pair).toBe(5);
    process.env.LOGIN_MAX_PER_EMAIL_IP = "-3";
    expect(limits().pair).toBe(5);
    delete process.env.LOGIN_MAX_PER_EMAIL_IP;
  });
});

describe("audit retention policy", () => {
  it("defaults: 2 years ordinary, 7 years protected", () => {
    expect(retentionConfig({})).toEqual({ generalDays: 730, protectedDays: 2555 });
  });
  it("never goes below the floor, protected never shorter than ordinary", () => {
    expect(retentionConfig({ AUDIT_RETENTION_DAYS: "1" }).generalDays).toBe(MIN_RETENTION_DAYS);
    expect(retentionConfig({ AUDIT_RETENTION_DAYS: "0", AUDIT_RETENTION_PROTECTED_DAYS: "0" })).toEqual({ generalDays: 730, protectedDays: 2555 });
    expect(retentionConfig({ AUDIT_RETENTION_DAYS: "1000", AUDIT_RETENTION_PROTECTED_DAYS: "200" })).toEqual({ generalDays: 1000, protectedDays: 1000 });
    expect(retentionConfig({ AUDIT_RETENTION_DAYS: "90", AUDIT_RETENTION_PROTECTED_DAYS: "10" })).toEqual({ generalDays: 90, protectedDays: MIN_PROTECTED_DAYS });
  });
  it("security and financial actions are protected; routine ones are not", () => {
    for (const a of ["auth.login", "auth.sessions_revoked", "agent.permissions", "collection.record", "emi.update", "emi.delete", "settings.update", "document.access", "application.status", "audit.retention"]) expect(isProtectedAction(a), a).toBe(true);
    for (const a of ["inquiry.update", "inquiry.create", "document.upload"]) expect(isProtectedAction(a), a).toBe(false);
  });
});

/** Minimal in-memory stand-in for a Firestore query, ordered by id. */
function fakeQuery(n: number) {
  const all = Array.from({ length: n }, (_, i) => ({ id: String(i).padStart(6, "0") }));
  let calls = 0;
  const make = (from = 0, lim = Infinity): unknown => ({
    startAfter: (s: { id: string }) => make(all.findIndex((x) => x.id === s.id) + 1, lim),
    limit: (l: number) => make(from, l),
    get: async () => { calls++; return { docs: all.slice(from, from + lim) }; },
  });
  return { q: make() as FirebaseFirestore.Query, calls: () => calls };
}

describe("scanAll / pageOf never hide records silently", () => {
  it("reads everything across chunks when under the cap", async () => {
    const f = fakeQuery(2500);
    const r = await scanAll(f.q, 5000);
    expect(r.docs.length).toBe(2500);
    expect(r.incomplete).toBe(false);
    expect(new Set(r.docs.map((d) => d.id)).size).toBe(2500);
    expect(f.calls()).toBeGreaterThan(2);
  });
  it("flags incomplete when more than the cap exist, and returns exactly the cap", async () => {
    const r = await scanAll(fakeQuery(1200).q, 1000);
    expect(r.docs.length).toBe(1000);
    expect(r.incomplete).toBe(true);
  });
  it("exactly the cap is complete (no false alarm)", async () => {
    const r = await scanAll(fakeQuery(1000).q, 1000);
    expect(r.docs.length).toBe(1000);
    expect(r.incomplete).toBe(false);
    expect((await scanAll(fakeQuery(0).q, 1000)).docs.length).toBe(0);
  });
  it("default cap is 5000", () => expect(SCAN_MAX).toBe(5000));
  it("pageOf reports totals, hasMore and offset correctly", () => {
    const all = Array.from({ length: 25 }, (_, i) => i);
    const p1 = pageOf(all, { limit: 10, offset: 0 });
    expect(p1.items.length).toBe(10);
    expect(p1.meta).toMatchObject({ matched: 25, returned: 10, hasMore: true, incomplete: false });
    const p3 = pageOf(all, { limit: 10, offset: 20 });
    expect(p3.items).toEqual([20, 21, 22, 23, 24]);
    expect(p3.meta.hasMore).toBe(false);
    expect(pageOf(all, { limit: 10, offset: 0 }, true).meta.incomplete).toBe(true);
    expect(pageOf([], { limit: 10, offset: 0 }).meta).toMatchObject({ matched: 0, returned: 0, hasMore: false });
  });
});

describe("content security policy builder", () => {
  const csp = buildCsp("abc123", false);
  it("is nonce based with strict-dynamic and no unsafe script sources in production", () => {
    expect(csp).toContain("script-src 'self' 'nonce-abc123' 'strict-dynamic'");
    expect(csp).not.toMatch(/script-src[^;]*unsafe/);
  });
  it("locks every other source type and has no wildcard or remote origin", () => {
    for (const d of ["default-src 'self'", "connect-src 'self'", "frame-src 'none'", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'", "font-src 'self'"]) expect(csp).toContain(d);
    expect(csp).not.toMatch(/https?:\/\//);
    expect(csp).not.toMatch(/(^|[\s;])\*([\s;]|$)/);
  });
  it("styles allow inline only (no remote origins); scripts never allow inline", () => {
    expect(csp).toContain("style-src 'self' 'unsafe-inline'");
    expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
  });
  it("dev mode alone may use unsafe-eval", () => {
    expect(buildCsp("n", true)).toContain("'unsafe-eval'");
    expect(csp).not.toContain("unsafe-eval");
  });
});
