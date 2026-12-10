import { expect, test } from "@playwright/test";
import { ADMIN, apiLogin, uiLogin } from "./helpers";

const sfx = Math.random().toString(36).slice(2, 8);
const agent = { name: `E2E Agent ${sfx}`, email: `e2e_${sfx}@test.com`, password: "AgentPass123" };

test.describe.configure({ mode: "serial" });

test("login screen: invalid credentials show an error; admin signs in", async ({ page }) => {
  await uiLogin(page, ADMIN.email, "wrong-password", false);
  await expect(page.getByText("Invalid email or password")).toBeVisible();
  await uiLogin(page, ADMIN.email, ADMIN.password);
  await page.waitForURL("**/dashboard");
  await expect(page.getByRole("heading", { name: /Welcome/ })).toBeVisible();
  // full navigation for admin
  for (const label of ["Dashboard", "Inquiry", "Document Verification", "Application Status", "Daily Sales", "Daily Collections", "Agent Management", "Collection Management", "Settings"]) {
    await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: label })).toBeVisible();
  }
});

test("unauthenticated users are redirected to login", async ({ page }) => {
  await page.goto("/inquiries");
  await expect(page).toHaveURL(/\/login/);
});

test("admin creates an agent and edits individual permissions; agent nav and pages follow", async ({ page, browser, request }) => {
  await apiLogin(request, ADMIN.email, ADMIN.password);
  await uiLogin(page, ADMIN.email, ADMIN.password);
  await page.goto("/agents");
  await page.getByRole("button", { name: "New agent" }).click();
  await page.getByLabel("Full name *").fill(agent.name);
  await page.getByLabel("Email *").fill(agent.email);
  await page.getByLabel("Temporary password *").fill(agent.password);
  await page.getByRole("button", { name: "Create agent" }).click();
  const row = page.getByTestId(`agent-${agent.email}`);
  await expect(row).toBeVisible();

  // Open the permission editor, disable inquiry.create, enable collections.view off (default has collections.view)
  await row.getByRole("button", { name: "Permissions" }).click();
  const dlg = page.getByRole("dialog");
  await expect(dlg.getByRole("switch", { name: "Inquiry: Create", exact: true })).toBeChecked();
  await dlg.getByRole("switch", { name: "Inquiry: Create", exact: true }).click();
  await dlg.getByRole("switch", { name: "Collections: View", exact: true }).click(); // disable
  await dlg.getByRole("button", { name: "Save permissions" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();

  // agent session
  const ctx = await browser.newContext();
  const ap = await ctx.newPage();
  await uiLogin(ap, agent.email, agent.password);
  await ap.waitForURL("**/dashboard");
  const nav = ap.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link", { name: "Inquiry" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Collection Management" })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Agent Management" })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Settings" })).toHaveCount(0);
  // direct URL access is enforced server-side, not just hidden
  for (const path of ["/agents", "/settings", "/collections", "/inquiries/new", "/daily-sales"]) {
    await ap.goto(path);
    await expect(ap).toHaveURL(/\/forbidden/);
  }
  const res = await ap.request.get("/api/agents");
  expect(res.status()).toBe(403);

  // admin re-enables collections.view -> agent gets it on next request
  await row.getByRole("button", { name: "Permissions" }).click();
  await page.getByRole("dialog").getByRole("switch", { name: "Collections: View", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Save permissions" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await ap.goto("/collections");
  await expect(ap.getByRole("heading", { name: "Collection Management" })).toBeVisible();

  // deactivate -> agent locked out
  await row.getByRole("switch", { name: `Active: ${agent.name}` }).click();
  await expect(page.getByText("Agent deactivated")).toBeVisible();
  await ap.goto("/dashboard");
  await expect(ap).toHaveURL(/\/login/);
  await ctx.close();
});
