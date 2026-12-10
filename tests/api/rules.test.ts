import { beforeAll, describe, expect, it } from "vitest";
import { ADMIN } from "./helpers";

/** Runs against the emulators by default, or the real project when REAL_FIREBASE_API_KEY + REAL_PROJECT_ID are set. */
const REAL_KEY = process.env.REAL_FIREBASE_API_KEY;
const PROJECT = REAL_KEY ? (process.env.REAL_PROJECT_ID ?? "loancrm-d5eb0") : "demo-loan-crm";
const FS = REAL_KEY ? "https://firestore.googleapis.com" : (process.env.FIRESTORE_EMULATOR_URL ?? "http://127.0.0.1:8080");
const ST = REAL_KEY ? "https://firebasestorage.googleapis.com" : (process.env.STORAGE_EMULATOR_URL ?? "http://127.0.0.1:9199");
const BUCKET = REAL_KEY ? (process.env.REAL_STORAGE_BUCKET ?? `${PROJECT}.firebasestorage.app`) : "demo-loan-crm.appspot.com";
const SIGN_IN = REAL_KEY
  ? `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${REAL_KEY}`
  : `${process.env.AUTH_EMULATOR ?? "http://127.0.0.1:9099"}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key`;
const base = `${FS}/v1/projects/${PROJECT}/databases/(default)/documents`;
const denied = (s: number) => expect([401, 403]).toContain(s);
let token = "";

beforeAll(async () => {
  const r = await fetch(SIGN_IN, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...ADMIN, returnSecureToken: true }) });
  token = (await r.json()).idToken;
  expect(token).toBeTruthy();
});

describe("security rules deny all direct client access", () => {
  it("firestore: unauthenticated read/write is denied", async () => {
    denied((await fetch(`${base}/users`)).status);
    denied((await fetch(`${base}/users?documentId=hacker`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ fields: { role: { stringValue: "ADMIN" } } }) })).status);
  });
  it("firestore: even a signed-in ADMIN token cannot read or write directly", async () => {
    const h = { authorization: `Bearer ${token}`, "content-type": "application/json" };
    for (const col of ["users", "inquiries", "customers", "collections", "emiRecords", "auditLogs", "systemSettings"]) denied((await fetch(`${base}/${col}`, { headers: h })).status);
    denied((await fetch(`${base}/inquiries?documentId=evil`, { method: "POST", headers: h, body: JSON.stringify({ fields: { x: { stringValue: "1" } } }) })).status);
  });
  it("storage: unauthenticated list/upload is denied", async () => {
    denied((await fetch(`${ST}/v0/b/${BUCKET}/o`)).status);
    denied((await fetch(`${ST}/v0/b/${BUCKET}/o?name=evil.txt`, { method: "POST", headers: { "content-type": "text/plain" }, body: "x" })).status);
  });
  it("storage: even a signed-in ADMIN token cannot list, upload or read", async () => {
    const h = { authorization: `Firebase ${token}` };
    denied((await fetch(`${ST}/v0/b/${BUCKET}/o`, { headers: h })).status);
    denied((await fetch(`${ST}/v0/b/${BUCKET}/o?name=documents%2Fevil.txt`, { method: "POST", headers: { ...h, "content-type": "text/plain" }, body: "x" })).status);
    denied((await fetch(`${ST}/v0/b/${BUCKET}/o/documents%2Fx?alt=media`, { headers: h })).status);
  });
});
