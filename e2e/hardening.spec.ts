import { expect, request as pwRequest, test } from "@playwright/test";
import { ADMIN, apiLogin, uiLogin } from "./helpers";

const sfx = Math.random().toString(36).slice(2, 8);
const mkAgent = (tag: string) => ({ name: `Hard ${tag} ${sfx}`, email: `hard_${tag}_${sfx}@test.com`, password: "AgentPass123" });
const base = () => process.env.PLAYWRIGHT_BASE_URL ?? process.env.API_BASE ?? "http://localhost:3000";
test.describe.configure({ mode: "serial" });

test("login rate limit: repeated wrong passwords show a clear 'try again later' message, then the lock ends", async ({ page, request }) => {
  const a = mkAgent("rl");
  await apiLogin(request, ADMIN.email, ADMIN.password);
  expect((await request.post("/api/agents", { data: { ...a, permissions: ["inquiry.view"] } })).ok()).toBeTruthy();
  await page.context().clearCookies();
  for (let i = 0; i < 5; i++) {
    await uiLogin(page, a.email, `wrong-${i}`, false);
    await expect(page.locator("form").getByRole("alert")).toContainText("Invalid email or password");
  }
  await uiLogin(page, a.email, `wrong-6`, false);
  await expect(page.locator("form").getByRole("alert")).toContainText(/too many/i);
  await expect(page.locator("form").getByRole("alert")).toContainText(/wait/i);
  await uiLogin(page, a.email, a.password, false); // correct password is refused while locked
  await expect(page.locator("form").getByRole("alert")).toContainText(/too many/i);
  await page.waitForTimeout(11_000); // LOGIN_WINDOW_SECONDS=10 on the test server
  await uiLogin(page, a.email, a.password);
  await expect(page).toHaveURL(/dashboard/);
});

test("logout in the browser revokes the session: a copied cookie is dead", async ({ page, context }) => {
  const a = mkAgent("lo");
  const api = await pwRequest.newContext({ baseURL: base() });
  await apiLogin(api, ADMIN.email, ADMIN.password);
  expect((await api.post("/api/agents", { data: { ...a, permissions: ["inquiry.view"] } })).ok()).toBeTruthy();
  await uiLogin(page, a.email, a.password);
  const cookie = (await context.cookies()).find((c) => c.name === "__crm_session")!;
  expect(cookie.httpOnly).toBe(true);
  expect(cookie.sameSite).toBe("Lax");
  const copy = await pwRequest.newContext({ baseURL: base(), extraHTTPHeaders: { cookie: `${cookie.name}=${cookie.value}` } });
  expect((await copy.get("/api/auth/me")).status()).toBe(200);
  await page.getByRole("button", { name: /user menu|account/i }).first().click().catch(() => {});
  await page.getByRole("menuitem", { name: /log ?out/i }).click();
  await expect(page).toHaveURL(/\/login/);
  expect((await copy.get("/api/auth/me")).status()).toBe(401);
  await page.goto("/inquiries");
  await expect(page).toHaveURL(/\/login/);
});

test("admin 'Sign out everywhere' button revokes an agent's sessions", async ({ page, request }) => {
  const a = mkAgent("so");
  await apiLogin(request, ADMIN.email, ADMIN.password);
  expect((await request.post("/api/agents", { data: { ...a, permissions: ["inquiry.view"] } })).ok()).toBeTruthy();
  const agentCtx = await pwRequest.newContext({ baseURL: base() });
  await apiLogin(agentCtx, a.email, a.password);
  expect((await agentCtx.get("/api/auth/me")).status()).toBe(200);
  await uiLogin(page, ADMIN.email, ADMIN.password);
  await page.goto("/agents");
  const row = page.getByTestId(`agent-${a.email}`);
  await row.getByRole("button", { name: "Sign out everywhere" }).click();
  await expect(page.getByText("Signed out everywhere")).toBeVisible();
  expect((await agentCtx.get("/api/auth/me")).status()).toBe(401);
});

const meta = (o: Record<string, unknown>) => ({ returned: 100, matched: 100, limit: 100, offset: 0, hasMore: false, incomplete: false, ...o });

test("capped lists tell the user when results are partial and 'Show more' asks for more", async ({ page }) => {
  await uiLogin(page, ADMIN.email, ADMIN.password);
  const limits: string[] = [];
  await page.route("**/api/applications**", (r) => {
    limits.push(new URL(r.request().url()).searchParams.get("limit") ?? "");
    return r.fulfill({ json: { items: [], meta: meta({ matched: 5000, hasMore: true, incomplete: true }) } });
  });
  await page.goto("/applications");
  await expect(page.getByTestId("list-incomplete")).toContainText(/incomplete/i);
  await expect(page.getByTestId("list-count")).toContainText("Showing 100 of 5,000+");
  await page.getByTestId("list-more").click();
  await expect.poll(() => limits.at(-1)).toBe("200");
});

test("reports warn that totals are incomplete instead of silently under-counting", async ({ page }) => {
  await uiLogin(page, ADMIN.email, ADMIN.password);
  await page.route("**/api/daily-sales?**", async (r) => {
    const res = await r.fetch();
    const j = await res.json();
    await r.fulfill({ json: { ...j, meta: meta({ matched: 5000, returned: j.items.length, incomplete: true }) } });
  });
  await page.goto("/daily-sales");
  await expect(page.getByTestId("list-incomplete")).toContainText(/narrow the filters/i);
});
