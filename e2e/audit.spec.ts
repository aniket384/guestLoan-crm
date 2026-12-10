import { expect, test } from "@playwright/test";
import { ADMIN, apiLogin, uiLogin } from "./helpers";

const sfx = Math.random().toString(36).slice(2, 8);
const agent = { name: `Audit UI ${sfx}`, email: `auditui_${sfx}@test.com`, password: "AgentPass123" };
test.describe.configure({ mode: "serial" });

test("setup: admin creates a bare agent (inquiry.view only)", async ({ request }) => {
  await apiLogin(request, ADMIN.email, ADMIN.password);
  const r = await request.post("/api/agents", { data: { ...agent, permissions: ["inquiry.view"] } });
  expect(r.ok()).toBeTruthy();
});

test("agent: empty state, restricted nav, direct URL blocked, logout ends session", async ({ page }) => {
  await uiLogin(page, agent.email, agent.password);
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link", { name: "Inquiry" })).toBeVisible();
  for (const l of ["Agent Management", "Settings", "Daily Sales", "Collection Management", "Sanction Mail", "Disbursement Mail"]) {
    await expect(nav.getByRole("link", { name: l })).toHaveCount(0);
  }
  await page.goto("/inquiries");
  await expect(page.getByText("No records found").or(page.getByText(/no inquiries/i)).first()).toBeVisible();
  for (const p of ["/agents", "/settings", "/sanction-mail", "/disbursement-mail", "/daily-sales", "/collections", "/inquiries/new"]) {
    await page.goto(p);
    await expect(page, p).toHaveURL(/forbidden/);
  }
  // logout, then protected page and back button must not expose data
  await page.goto("/dashboard");
  await page.getByRole("button", { name: /user menu|account|sign out|logout/i }).first().click().catch(() => {});
  await page.getByRole("menuitem", { name: /sign out|log ?out/i }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/inquiries");
  await expect(page).toHaveURL(/\/login/);
  await page.goBack();
  await expect(page).not.toHaveURL(/\/inquiries$/);
});

test("login form: validation and wrong password errors; inactive route stays on login", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/login/);
  await uiLogin(page, agent.email, "WrongPass999", false);
  await expect(page.getByText("Invalid email or password")).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
});

test("API failure shows an error state instead of a blank page", async ({ page }) => {
  await uiLogin(page, ADMIN.email, ADMIN.password);
  await page.route("**/api/inquiries**", (r) => r.fulfill({ status: 500, contentType: "application/json", body: '{"error":"Internal server error"}' }));
  await page.goto("/inquiries");
  await expect(page.getByText(/error|failed|try again|something went wrong/i).first()).toBeVisible();
});
