import { expect, type APIRequestContext, type Page } from "@playwright/test";

export const ADMIN = { email: process.env.TEST_ADMIN_EMAIL ?? "admin@test.com", password: process.env.TEST_ADMIN_PASSWORD ?? "Passw0rd!123" };
const REAL_KEY = process.env.REAL_FIREBASE_API_KEY;

export async function uiLogin(page: Page, email: string, password: string, expectOk = true) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  if (expectOk) await page.waitForURL("**/dashboard");
}

export async function apiLogin(request: APIRequestContext, email: string, password: string) {
  const r = await fetch(REAL_KEY ? `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${REAL_KEY}` : `http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  const { idToken } = await r.json();
  const s = await request.post("/api/auth/session", { data: { idToken } });
  expect(s.ok()).toBeTruthy();
}
