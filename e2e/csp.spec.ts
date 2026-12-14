import { expect, test, type Page } from "@playwright/test";
import { ADMIN, uiLogin } from "./helpers";

/** Collect every CSP violation the browser reports while pages load and are used. */
async function watchViolations(page: Page) {
  const violations: string[] = [];
  await page.addInitScript(() => {
    (window as unknown as { __csp: string[] }).__csp = [];
    document.addEventListener("securitypolicyviolation", (e) => (window as unknown as { __csp: string[] }).__csp.push(`${e.violatedDirective} ${e.blockedURI} ${e.sourceFile ?? ""}`));
  });
  page.on("console", (m) => { if (/content security policy/i.test(m.text())) violations.push(m.text()); });
  return {
    all: async () => [...violations, ...(await page.evaluate(() => (window as unknown as { __csp?: string[] }).__csp ?? []).catch(() => [] as string[]))],
  };
}

test("CSP header: nonce-based, no wildcard or unsafe-eval, fresh nonce per request", async ({ request }) => {
  const a = (await request.get("/login")).headers()["content-security-policy"];
  const b = (await request.get("/login")).headers()["content-security-policy"];
  expect(a).toBeTruthy();
  expect(a).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'/);
  expect(a).not.toContain("unsafe-eval");
  expect(a).not.toMatch(/script-src[^;]*unsafe-inline/);
  expect(a).not.toMatch(/(^|[\s;])\*([\s;]|$)/);
  for (const d of ["default-src 'self'", "connect-src 'self'", "object-src 'none'", "base-uri 'self'", "frame-ancestors 'none'", "frame-src 'none'", "form-action 'self'"]) expect(a).toContain(d);
  expect(a).not.toBe(b); // nonce differs per request
});

test("login and every app page load and work with zero CSP violations", async ({ page }) => {
  const w = await watchViolations(page);
  await page.goto("/login");
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await uiLogin(page, ADMIN.email, ADMIN.password); // hydration + fetch + navigation under CSP
  for (const p of ["/dashboard", "/inquiries", "/inquiries/new", "/documents", "/applications", "/sanction-mail", "/disbursement-mail", "/daily-sales", "/daily-collections", "/agents", "/collections", "/loans", "/promises", "/calls", "/field-visits", "/settings", "/forbidden"]) {
    await page.goto(p);
    await page.waitForLoadState("networkidle");
    expect(await w.all(), `CSP violations on ${p}`).toEqual([]);
  }
  // charts (inline style attributes) and a modal on the dashboard / agents page
  await page.goto("/agents");
  await page.getByRole("button", { name: "New agent" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(await w.all()).toEqual([]);
});

test("CSP actually blocks injected inline handlers/scripts and foreign origins", async ({ page }) => {
  await page.goto("/login");
  const result = await page.evaluate(async () => {
    const seen: string[] = [];
    document.addEventListener("securitypolicyviolation", (e) => seen.push(e.violatedDirective));
    (window as unknown as { __x?: number }).__x = 0;
    // What an XSS payload looks like when injected as markup: an inline event handler and a parser-inserted inline script.
    const host = document.createElement("div");
    document.body.appendChild(host);
    host.innerHTML = `<img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" onload="window.__x=1" onerror="window.__x=1">`;
    const frame = document.createElement("iframe");
    frame.src = "https://example.com/"; // frame-src 'none'
    document.body.appendChild(frame);
    const ext = await fetch("https://example.com/", { mode: "no-cors" }).then(() => "allowed", () => "blocked");
    const img = await new Promise((res) => { const i = new Image(); i.onload = () => res("allowed"); i.onerror = () => res("blocked"); i.src = "https://example.com/x.png"; });
    await new Promise((r) => setTimeout(r, 300));
    return { x: (window as unknown as { __x: number }).__x, ext, img, seen };
  });
  expect(result.x).toBe(0); // neither the inline handler nor the framed script ran
  expect(result.ext).toBe("blocked"); // connect-src
  expect(result.img).toBe("blocked"); // img-src
  expect(result.seen.some((d) => d.startsWith("script-src"))).toBe(true);
  expect(result.seen.some((d) => d.startsWith("connect-src"))).toBe(true);
  expect(result.seen.some((d) => d.startsWith("img-src"))).toBe(true);
  expect(result.seen.some((d) => d.startsWith("frame-src"))).toBe(true);
});
