import { expect, test, type Page } from "@playwright/test";
import { ADMIN, uiLogin } from "./helpers";

const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const rnd = () => Math.random().toString(36).slice(2, 8);

async function setup(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (/content security policy/i.test(m.text())) errors.push(m.text()); });
  await uiLogin(page, ADMIN.email, ADMIN.password);
  return errors;
}
async function newInquiry(page: Page, approved = true) {
  const api = page.context().request;
  const s = rnd();
  const r = await api.post("/api/inquiries", { data: { customer: { name: `Flow ${s}`, email: `f_${s}@mail.com`, phone: "9000033333", address: "3 Flow Road, Pune" }, remarks: "e2e" } });
  expect(r.ok()).toBeTruthy();
  const id = (await r.json()).id as string;
  if (approved) expect((await api.post(`/api/inquiries/${id}/status`, { data: { status: "Approved", remarks: "e2e" } })).ok()).toBeTruthy();
  return id;
}
async function nameOf(page: Page, id: string) { return ((await (await page.context().request.get(`/api/inquiries/${id}`)).json()).customerName ?? (await (await page.context().request.get(`/api/inquiries/${id}`)).json()).customer?.name) as string; }

test("UI: add EMI, part payment, verify, promise to pay, call log", async ({ page }) => {
  const errors = await setup(page);
  const id = await newInquiry(page);
  await page.goto(`/inquiries/${id}`);

  // Add EMI (2 installments) via dialog
  await page.getByRole("button", { name: "Add EMI" }).click();
  let dlg = page.getByRole("dialog");
  await dlg.getByLabel("First EMI date *").fill(day(-2));
  await dlg.getByLabel("EMI amount (₹) *").fill("1000");
  await dlg.getByLabel("Installments").fill("2");
  await dlg.getByRole("button", { name: "Add EMI" }).click();
  await expect(page.getByText("EMI #1 · ₹1,000.00")).toBeVisible();
  await expect(page.getByText("EMI #2 · ₹1,000.00")).toBeVisible();

  // Adding more continues numbering (#3), never a second #1
  await page.getByRole("button", { name: "Add EMI" }).click();
  dlg = page.getByRole("dialog");
  await dlg.getByLabel("First EMI date *").fill(day(60));
  await dlg.getByLabel("EMI amount (₹) *").fill("1000");
  await dlg.getByRole("button", { name: "Add EMI" }).click();
  await expect(page.getByText("EMI #3 · ₹1,000.00")).toBeVisible();
  await expect(page.getByText(/EMI #1 ·/)).toHaveCount(1);

  // Correct a wrongly entered EMI (#3: amount 1000 -> 1200)
  await page.getByRole("listitem").filter({ hasText: "EMI #3" }).getByRole("button", { name: "Edit" }).click();
  dlg = page.getByRole("dialog");
  await dlg.getByLabel("EMI amount (₹) *").fill("1200");
  await dlg.getByRole("button", { name: "Save correction" }).click();
  await expect(dlg).toBeHidden();
  await expect(page.getByText("EMI #3 · ₹1,200.00")).toBeVisible();

  // Part payment of ₹400 on EMI #1
  await page.getByRole("button", { name: "Record payment" }).first().click();
  dlg = page.getByRole("dialog");
  await dlg.getByLabel("Part paid").check();
  await dlg.getByLabel("Current payment amount (₹) *").fill("400");
  await dlg.getByLabel("Payment method *").selectOption({ index: 1 });
  await dlg.getByLabel("Payment platform *").fill("PhonePe");
  await dlg.getByLabel(/Transaction ID/).fill(`TXN${rnd()}${rnd()}`);
  await expect(dlg.getByTestId("remaining-after")).toContainText("600.00");
  await dlg.getByRole("button", { name: "Submit for verification" }).click();
  await expect(dlg).toBeHidden();

  // Collections page: admin verifies it (confirm() dialog)
  const name = await nameOf(page, id);
  await page.goto("/collections?tab=payments");
  await expect(page.getByRole("heading", { name: "Collection Management" })).toBeVisible();
  await page.getByRole("tab", { name: "Payment verification" }).click();
  page.once("dialog", (d) => d.accept());
  await page.locator("li, tr").filter({ hasText: name }).getByRole("button", { name: "Verify" }).first().click();
  await page.goto(`/inquiries/${id}`);
  await expect(page.getByText(/Paid ₹400.00/)).toBeVisible();
  await expect(page.getByText("PART PAID").first()).toBeVisible();

  // Promise to pay on EMI #2
  await page.goto(`/inquiries/${id}`);
  await page.getByRole("button", { name: "Promise for EMI #2" }).click();
  dlg = page.getByRole("dialog");
  await dlg.getByLabel("Promise date *").fill(day(3));
  await dlg.getByRole("button", { name: "Save promise" }).click();
  await expect(dlg).toBeHidden();
  await expect(page.getByText(/EMI #2 · ₹1,000.00 on/)).toBeVisible();

  // Log a call
  await page.getByRole("button", { name: "Log call" }).click();
  dlg = page.getByRole("dialog");
  await dlg.getByLabel("Call status *").selectOption({ index: 1 });
  await dlg.getByRole("button", { name: "Save call" }).click();
  await expect(dlg).toBeHidden();
  await expect(page.getByText("Collection calls").first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("UI: bank account + cheque, reject and reopen", async ({ page }) => {
  const errors = await setup(page);
  const id = await newInquiry(page, false);
  await page.goto(`/inquiries/${id}`);

  await page.getByRole("button", { name: "Add account" }).click();
  let dlg = page.getByRole("dialog");
  await dlg.getByLabel("Bank name").fill("HDFC Bank");
  await dlg.getByLabel("Account holder").fill("Flow Tester");
  await dlg.getByLabel("Account number").fill("123456789012");
  await dlg.getByLabel("IFSC").fill("HDFC0001234");
  await dlg.getByRole("button", { name: "Add account" }).click();
  await expect(page.getByText(/9012/).first()).toBeVisible();

  await page.getByRole("button", { name: "Add cheque" }).click();
  dlg = page.getByRole("dialog");
  await dlg.getByLabel("Cheque number").fill("000123");
  await dlg.getByRole("button", { name: "Add cheque" }).click();
  await expect(page.getByText("000123")).toBeVisible();
  await page.getByRole("button", { name: "Mark presented" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByText("Presented").first()).toBeVisible();

  // Reject with a reason, then reopen
  const rej = page.getByRole("heading", { name: "Rejection", exact: true }).locator("xpath=../..");
  await rej.getByRole("button", { name: "Reject", exact: true }).click();
  await page.getByRole("button", { name: "Reject inquiry" }).click();
  await expect(page.getByText("Rejected").first()).toBeVisible();
  await page.getByRole("button", { name: "Reopen" }).click();
  await page.getByRole("dialog").getByRole("textbox").fill("Customer submitted more documents");
  await page.getByRole("button", { name: "Reopen inquiry" }).click();
  await expect(rej.getByRole("button", { name: "Reject", exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test("UI: loan extension request and loan labels", async ({ page }) => {
  const errors = await setup(page);
  const id = await newInquiry(page);
  const api = page.context().request;
  const loan = await api.post("/api/loans", { data: { inquiryId: id, loanAmount: "60000", disbursedAmount: "59000", disbursementDate: day(-1), processingFee: "1000", annualRatePct: 12, tenureMonths: 6, firstEmiDate: day(10) } });
  expect(loan.ok()).toBeTruthy();
  const loanId = (await loan.json()).id as string;

  await page.goto(`/loans/${loanId}`);
  await expect(page.getByRole("heading", { name: /LN-/ }).getByText("Fresh")).toBeVisible();
  await page.getByRole("button", { name: "Request extension" }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("Requested extension (months) *").fill("3");
  await dlg.getByLabel("Reason *").fill("Customer cash flow delay");
  await dlg.getByRole("button", { name: "Save draft" }).click();
  await expect(dlg).toBeHidden();
  await expect(page.getByText(/DRAFT/i).first()).toBeVisible();

  await page.goto("/loans");
  await page.getByLabel("Status").selectOption("FRESH");
  await expect(page.getByText(/LN-/).first()).toBeVisible();
  await page.getByLabel("Status").selectOption("EXTEND");
  await expect(page.getByText("No loans").first().or(page.getByText(/LN-/).first())).toBeVisible();
  expect(errors).toEqual([]);
});

test.describe("mobile 390px", () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test("new pages have no horizontal overflow", async ({ page }) => {
    const errors = await setup(page);
    const id = await newInquiry(page);
    for (const p of ["/loans", "/promises", "/calls", "/field-visits", "/collections", "/inquiries", `/inquiries/${id}`, "/settings"]) {
      await page.goto(p);
      await page.waitForLoadState("networkidle");
      const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(over, `${p} overflows by ${over}px`).toBeLessThanOrEqual(1);
    }
    expect(errors).toEqual([]);
  });
});

test("UI: admin edits and deletes an agent; brand name shown", async ({ page }) => {
  const errors = await setup(page);
  const s = rnd();
  const r = await page.context().request.post("/api/agents", { data: { name: `Temp Agent ${s}`, email: `tmp_${s}@test.com`, password: "AgentPass123", permissions: [] } });
  expect(r.ok()).toBeTruthy();
  await page.goto("/agents");
  await expect(page).toHaveTitle(/Rakshitdhan Micro Finance/);
  const row = page.getByTestId(`agent-tmp_${s}@test.com`);
  await row.getByRole("button", { name: "Edit" }).click();
  let dlg = page.getByRole("dialog");
  await dlg.getByLabel("Name").fill(`Renamed ${s}`);
  await dlg.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText(`Renamed ${s}`)).toBeVisible();
  await page.getByTestId(`agent-tmp_${s}@test.com`).getByRole("button", { name: /Delete/ }).click();
  dlg = page.getByRole("dialog");
  await dlg.getByRole("button", { name: "Delete agent" }).click();
  await expect(page.getByText(`Renamed ${s}`)).toHaveCount(0);
  expect(errors).toEqual([]);
});
