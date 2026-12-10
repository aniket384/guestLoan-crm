export const BASE = process.env.API_BASE ?? "http://localhost:3000";
const REAL_KEY = process.env.REAL_FIREBASE_API_KEY; // set => run against a real Firebase project
const SIGN_IN = REAL_KEY
  ? `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${REAL_KEY}`
  : `${process.env.AUTH_EMULATOR ?? "http://127.0.0.1:9099"}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key`;

export class Client {
  cookie = "";
  async login(email: string, password: string) {
    const r = await fetch(SIGN_IN, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password, returnSecureToken: true }),
    });
    const j = await r.json();
    if (!j.idToken) return new Response(null, { status: 401 });
    const s = await fetch(`${BASE}/api/auth/session`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ idToken: j.idToken }) });
    this.cookie = (s.headers.get("set-cookie") ?? "").split(";")[0];
    return s;
  }
  async req(method: string, path: string, body?: unknown, raw?: BodyInit) {
    const res = await fetch(`${BASE}${path}`, {
      method, redirect: "manual",
      headers: { cookie: this.cookie, ...(body !== undefined ? { "content-type": "application/json" } : {}) },
      body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
    });
    const ct = res.headers.get("content-type") ?? "";
    const data = ct.includes("json") ? await res.json() : await res.text();
    return { status: res.status, data, res };
  }
  get = (p: string) => this.req("GET", p);
  post = (p: string, b?: unknown) => this.req("POST", p, b ?? {});
  patch = (p: string, b: unknown) => this.req("PATCH", p, b);
  del = (p: string) => this.req("DELETE", p);
}

export const ADMIN = { email: process.env.TEST_ADMIN_EMAIL ?? "admin@test.com", password: process.env.TEST_ADMIN_PASSWORD ?? "Passw0rd!123" };
export const uniq = () => Math.random().toString(36).slice(2, 8);

/** Bytes starting with a real PDF signature (uploads are checked against magic bytes). */
export const pdfBytes = (size = 100) => { const b = new Uint8Array(Math.max(size, 8)).fill(65); b.set([0x25, 0x50, 0x44, 0x46, 0x2d]); return b; };
