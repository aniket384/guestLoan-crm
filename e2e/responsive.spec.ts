import { expect, test } from "@playwright/test";
import { ADMIN, uiLogin } from "./helpers";

const widths = [360, 390, 430, 768, 1024, 1280, 1440];
const pages = ["/dashboard", "/inquiries", "/inquiries/new", "/documents", "/applications", "/sanction-mail", "/disbursement-mail", "/daily-sales", "/daily-collections", "/agents", "/collections", "/collections?tab=reminders", "/collections?tab=defaulters", "/collections?tab=fees", "/settings"];

for (const w of widths) {
  test(`no horizontal overflow at ${w}px`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: 900 });
    await uiLogin(page, ADMIN.email, ADMIN.password);
    await page.waitForURL("**/dashboard");
    for (const p of pages) {
      await page.goto(p);
      await page.waitForLoadState("networkidle");
      const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(over, `${p} overflows by ${over}px at ${w}px`).toBeLessThanOrEqual(0);
    }
    // inquiry detail page
    await page.goto("/inquiries");
    await page.waitForLoadState("networkidle");
    const first = page.locator('a[href^="/inquiries/"]:not([href="/inquiries/new"]):visible').first();
    expect(await first.count(), "need at least one inquiry to test the detail page").toBeGreaterThan(0);
    {
      await first.click();
      await page.waitForURL(/\/inquiries\/(?!new)[^/]+$/);
      await page.waitForLoadState("networkidle");
      const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(over, `inquiry detail overflows at ${w}px`).toBeLessThanOrEqual(0);
    }
  });
}

test("mobile: sidebar becomes a drawer; modals fit the screen", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await uiLogin(page, ADMIN.email, ADMIN.password);
  await page.waitForURL("**/dashboard");
  await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();
  await page.getByRole("button", { name: "Open menu" }).click();
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Agent Management" }).click();
  await expect(page).toHaveURL(/\/agents/);
  await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();
  await page.getByRole("button", { name: "New agent" }).click();
  const box = await page.getByRole("dialog").boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(360);
  expect(box!.y + box!.height).toBeLessThanOrEqual(740);
});
