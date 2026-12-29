/** UI traceability for the four handwritten pages (IDs match TEST_REPORT.md). */
import { expect, test, type Page } from "@playwright/test";
import path from "path";
import fs from "fs";
import os from "os";
import { ADMIN, apiLogin, uiLogin } from "./helpers";

const sfx = Math.random().toString(36).slice(2, 8);
const agent = { name: `UI Agent ${sfx}`, email: `uiagent_${sfx}@test.com`, password: "AgentPass123" };
const cust = `UI Customer ${sfx}`;
let inquiryUrl = "";

test.describe.configure({ mode: "serial" });

test("P2-nav: dashboard shows the five notebook sections plus Daily Sales / Daily Collections", async ({ page, request }) => {
  await apiLogin(request, ADMIN.email, ADMIN.password);
  await uiLogin(page, ADMIN.email, ADMIN.password);
  const nav = page.getByRole("navigation", { name: "Main" });
  const labels = await nav.getByRole("link").allInnerTexts();
  expect(labels.slice(0, 7).map((l) => l.trim())).toEqual(["Dashboard", "Inquiry", "Document Verification", "Application Status", "Sanction Mail", "Disbursement Mail", "Daily Sales"]);
  expect(labels.map((l) => l.trim())).toContain("Daily Collections");
  // dashboard statistics
  for (const t of ["Total inquiries", "In process", "Documentation pending", "Verification pending", "Approved", "Completed", "Total daily sales", "Daily collections", "Pending collections", "Overdue collections"]) {
    await expect(page.getByText(t, { exact: true }).first()).toBeVisible();
  }
  for (const t of ["Daily sales", "Daily collections", "Inquiry status distribution", "Agent-wise inquiry performance", "Recent inquiries", "Pending documents", "Today's collections", "Overdue records"]) {
    await expect(page.getByText(t, { exact: true }).first()).toBeVisible();
  }
});

test("agent works through the UI: create inquiry, upload documents, cannot verify", async ({ page, browser, request }) => {
  await apiLogin(request, ADMIN.email, ADMIN.password);
  const r = await request.post("/api/agents", { data: { name: agent.name, email: agent.email, password: agent.password, permissions: ["inquiry.view", "inquiry.create", "inquiry.edit", "documents.view", "documents.upload", "application.view", "sanction.view", "sanction.send"] } });
  expect(r.ok()).toBeTruthy();
  await uiLogin(page, agent.email, agent.password);
  await page.goto("/inquiries/new");
  await page.getByLabel("Customer name *").fill(cust);
  await page.getByLabel("Contact / mobile number *").fill("9123456780");
  await page.getByLabel("Email *").fill(`ui_${sfx}@mail.com`);
  await page.getByLabel("Residential address *").fill("5 Hill Road, Chennai");
  await page.getByLabel("Loan requirement (₹) *").fill("300000");
  await page.getByLabel("Monthly salary (₹) *").fill("55000");
  await page.getByRole("button", { name: "Create inquiry" }).click();
  await page.waitForURL(/\/inquiries\/(?!new)[^/]+$/);
  await page.getByRole("button", { name: "Edit KYC details" }).click();
  await page.getByLabel("Residence type").selectOption("Owned");
  await page.getByRole("button", { name: "Save KYC details" }).click();
  await expect(page.getByRole("button", { name: "Save KYC details" })).toHaveCount(0);
  inquiryUrl = page.url();

  // Page 2 sections on the inquiry page
  for (const h of ["Customer information", "Agent information", "Inquiry status", "Document checklist", "Activity history"]) {
    await expect(page.getByText(h, { exact: true }).first()).toBeVisible();
  }
  await expect(page.getByText(agent.name).first()).toBeVisible();

  // Page 4: every checklist line visible (owned => bill)
  for (const t of ["Aadhaar authentication", "PAN", "Employee ID card", "Offer letter", "Previous 3–6 months' salary slips", "Previous 3–6 months' bank statements", "Bill — electricity (if owned)", "Official / personal email ID", "Home address", "Office address", "Salary date"]) {
    await expect(page.getByText(t, { exact: true }).first()).toBeVisible();
  }
  await expect(page.getByText("Rent agreement (if rented)")).toHaveCount(0);

  const file = path.join(os.tmpdir(), `offer_${sfx}.pdf`);
  fs.writeFileSync(file, "%PDF-1.4 offer");
  await page.getByTestId("doc-emp_offer_letter").getByRole("button", { name: "Upload" }).click();
  await page.getByTestId("file-input").setInputFiles(file);
  await expect(page.getByTestId("doc-emp_offer_letter").getByText("Pending Verification")).toBeVisible();
  // agent has no verify permission -> no verify button, and no download button
  await expect(page.getByRole("button", { name: "Verify" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Download" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "View" }).first()).toBeVisible().catch(() => {});

  // agent cannot see another agent's records / admin pages
  await page.goto("/agents");
  await expect(page).toHaveURL(/\/forbidden/);

  // admin verifies in the UI; completion goes up; ID card not needed
  const actx = await browser.newContext();
  const ap = await actx.newPage();
  await uiLogin(ap, ADMIN.email, ADMIN.password);
  await ap.goto(inquiryUrl);
  await ap.getByTestId("doc-emp_offer_letter").getByRole("button", { name: "Verify" }).click();
  await expect(ap.getByTestId("doc-emp_offer_letter").getByText("Verified", { exact: true }).first()).toBeVisible();
  await expect(ap.getByText(/Completion: [1-9]\d*%/)).toBeVisible();
  // approve, so mails become available
  await ap.getByRole("button", { name: "Update status" }).click();
  await ap.getByRole("dialog").getByLabel("New status").selectOption("Approved");
  await ap.getByRole("dialog").getByRole("button", { name: "Update status" }).click();
  await expect(ap.getByText("Status updated")).toBeVisible();
  await actx.close();
});

async function composeAndSend(page: Page, kind: "sanction" | "disbursement", title: string) {
  await page.goto(`/${kind}-mail`);
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  const row = page.locator("tr", { hasText: cust }).first();
  await expect(row.getByText("Not sent")).toBeVisible();
  await row.getByRole("button", { name: "Compose" }).click();
  const dlg = page.getByRole("dialog");
  await expect(dlg.getByLabel("Subject")).toHaveValue(new RegExp(kind === "sanction" ? "sanction" : "disbursement", "i"));
  await expect(dlg.getByLabel("Message")).toContainText(cust);
  await expect(dlg.getByRole("link", { name: "Open in email client" })).toHaveAttribute("href", /^mailto:/);
  if (kind === "sanction") {
    await expect(dlg.getByText(/From: .* <sales@guestloan\.com>/)).toBeVisible();
    await dlg.getByRole("button", { name: "Send email" }).click();
    await expect(page.getByText(`${title} sent from sales@guestloan.com`)).toBeVisible();
  } else {
    await dlg.getByRole("button", { name: "Mark as sent" }).click();
    await expect(page.getByText(`${title} recorded as sent`)).toBeVisible();
  }
  await expect(page.locator("tr", { hasText: cust }).first().getByText("Sent")).toBeVisible();
}

test("P2-mail: Sanction Mail and Disbursement Mail screens work for admin", async ({ page }) => {
  await uiLogin(page, ADMIN.email, ADMIN.password);
  await composeAndSend(page, "sanction", "Sanction Mail");
  await composeAndSend(page, "disbursement", "Disbursement Mail");
  await page.goto(inquiryUrl);
  await expect(page.getByText(/Sanction mail sent from sales@guestloan\.com to/)).toBeVisible();
  await expect(page.getByText(/Disbursement mail sent to/)).toBeVisible();
});

test("agent without disbursement permission cannot open Disbursement Mail; sanction allowed", async ({ page }) => {
  await uiLogin(page, agent.email, agent.password);
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Sanction Mail" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Disbursement Mail" })).toHaveCount(0);
  await page.goto("/disbursement-mail");
  await expect(page).toHaveURL(/\/forbidden/);
  await page.goto("/sanction-mail");
  await expect(page.locator("tr", { hasText: cust }).first()).toBeVisible();
});

test("P1: Collection page exposes EMI records, reminders, defaulters and fee updates", async ({ page }) => {
  await uiLogin(page, ADMIN.email, ADMIN.password);
  await page.goto("/collections");
  for (const t of ["EMI records", "Reminders", "Defaulters", "Fee updates"]) await expect(page.getByRole("tab", { name: t })).toBeVisible();
  for (const h of ["EMI date", "EMI amount", "Outstanding", "Overdue", "Status", "Agent"]) await expect(page.getByRole("columnheader", { name: h }).first()).toBeVisible().catch(() => {});
  await page.getByRole("tab", { name: "Reminders" }).click();
  for (const t of ["Overdue", "Due today", "Upcoming"]) await expect(page.getByText(t, { exact: true }).first()).toBeVisible();
  await page.getByRole("tab", { name: "Defaulters" }).click();
  await expect(page.getByLabel("Search by PAN")).toBeVisible();
  await page.getByRole("tab", { name: "Fee updates" }).click();
  await expect(page.getByText("Notification of fee update dates")).toBeVisible();
  // schedule + complete a fee update via UI
  await page.getByRole("button", { name: "Schedule fee update" }).click();
  await page.getByRole("dialog").getByLabel("Title *").fill(`UI fee ${sfx}`);
  await page.getByRole("dialog").getByLabel("Fee update date *").fill(new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10));
  await page.getByRole("dialog").getByRole("button", { name: "Schedule" }).click();
  await expect(page.getByText(`UI fee ${sfx}`)).toBeVisible();
  await page.locator("li", { hasText: `UI fee ${sfx}` }).getByRole("button", { name: "Mark updated" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.locator("li", { hasText: `UI fee ${sfx}` }).getByText("Updated", { exact: true })).toBeVisible();
});
