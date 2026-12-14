import { expect, test } from "@playwright/test";
import { ADMIN, uiLogin } from "./helpers";

/** New modules in a real browser: loan page with a full schedule, inquiry cards, list pages, case status change. */
test("loan, case, bank and follow-up modules work end to end in the browser", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (/content security policy/i.test(m.text())) errors.push(m.text()); });
  await uiLogin(page, ADMIN.email, ADMIN.password);
  const api = page.context().request;
  const s = Math.random().toString(36).slice(2, 8);

  const inq = await api.post("/api/inquiries", { data: { customer: { name: `Browser ${s}`, email: `b_${s}@mail.com`, phone: "9000011111", address: "7 Browser Road, Pune" }, remarks: "e2e" } });
  expect(inq.ok()).toBeTruthy();
  const id = (await inq.json()).id as string;
  expect((await api.post(`/api/inquiries/${id}/status`, { data: { status: "Approved", remarks: "e2e" } })).ok()).toBeTruthy();
  const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  const loan = await api.post("/api/loans", { data: { inquiryId: id, loanAmount: "60000", disbursedAmount: "59000", disbursementDate: day(-1), processingFee: "1000", annualRatePct: 12, tenureMonths: 6, firstEmiDate: day(10) } });
  expect(loan.ok()).toBeTruthy();
  const loanId = (await loan.json()).id as string;

  // Loan page: full schedule (6 rows, not three)
  await page.goto(`/loans/${loanId}`);
  await expect(page.getByText("Loan information")).toBeVisible();
  await expect(page.getByText("LN-", { exact: false }).first()).toBeVisible();
  await expect(page.locator("table tbody tr")).toHaveCount(6);

  // Inquiry page shows the new cards
  await page.goto(`/inquiries/${id}`);
  for (const t of ["Case management", "Bank accounts & cheques", "Collection calls", "Field visits"]) await expect(page.getByText(t).first()).toBeVisible();

  // Case status: FRESH -> ACTIVE through the dialog
  await page.getByRole("button", { name: "Change case status" }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("New case status").selectOption("ACTIVE");
  await dlg.getByLabel("Remarks").fill("Starting collections");
  await dlg.getByRole("button", { name: "Update case status" }).click();
  await expect(page.getByText("ACTIVE").first()).toBeVisible();

  // List pages render
  for (const [p, h] of [["/loans", "Loans"], ["/promises", "Promises to Pay"], ["/calls", "Collection Calls"], ["/field-visits", "Field Visits"]] as const) {
    await page.goto(p);
    await expect(page.getByRole("heading", { name: h })).toBeVisible();
  }
  expect(errors).toEqual([]);
});
