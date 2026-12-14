import { expect, test } from "@playwright/test";
import path from "path";
import fs from "fs";
import os from "os";
import { ADMIN, uiLogin } from "./helpers";

const sfx = Math.random().toString(36).slice(2, 8);
const pan = "QWERT" + String(Math.floor(1000 + Math.random() * 8999)) + "Z";
const name = `Workflow Customer ${sfx}`;
const iso = (d: number) => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10);

test("inquiry → documents → status → EMI → collection → defaulter search", async ({ page }) => {
  await uiLogin(page, ADMIN.email, ADMIN.password);
  await page.waitForURL("**/dashboard");

  // --- create inquiry
  await page.goto("/inquiries/new");
  await page.getByLabel("Customer name *").fill(name);
  await page.getByLabel("Contact / mobile number *").fill("9812345678");
  await page.getByLabel("Email *").fill(`wf_${sfx}@mail.com`);
  await page.getByLabel("Residential address *").fill("22 Park Street, Kolkata");
  await page.getByLabel("Loan requirement (₹) *").fill("250000");
  await page.getByLabel("Monthly salary (₹) *").fill("60000");
  await page.getByRole("button", { name: "Create inquiry" }).click();
  await page.waitForURL(/\/inquiries\/(?!new)[^/]+$/);
  await expect(page.getByRole("heading", { name })).toBeVisible();
  // PAN / residence type are KYC details, captured on the inquiry page (not on the inquiry form)
  await page.getByRole("button", { name: "Edit KYC details" }).click();
  await page.getByLabel("Residence type").selectOption("Rented");
  await page.getByLabel("PAN", { exact: true }).fill(pan);
  await page.getByRole("button", { name: "Save KYC details" }).click();
  await expect(page.getByRole("button", { name: "Save KYC details" })).toHaveCount(0);
  const detailUrl = page.url();

  // checklist: rented => rent agreement, no electricity bill
  await expect(page.getByTestId("doc-res_rent")).toBeVisible();
  await expect(page.getByTestId("doc-res_electricity")).toHaveCount(0);
  await expect(page.getByText("Completion: 0%")).toBeVisible();

  // --- upload Aadhaar
  const file = path.join(os.tmpdir(), `aadhaar_${sfx}.pdf`);
  fs.writeFileSync(file, "%PDF-1.4 test");
  await page.getByTestId("doc-aadhaar").getByRole("button", { name: "Upload" }).click();
  await page.getByTestId("file-input").setInputFiles(file);
  await expect(page.getByTestId("doc-aadhaar").getByText("Pending Verification")).toBeVisible();

  // --- reject with reason, then verify
  await page.getByTestId("doc-aadhaar").getByRole("button", { name: "Reject" }).click();
  await page.getByRole("dialog").getByLabel("Reason *").fill("Image is cut off");
  await page.getByRole("dialog").getByRole("button", { name: "Reject" }).click();
  await expect(page.getByTestId("doc-aadhaar").getByText("Reason: Image is cut off")).toBeVisible();
  await page.getByTestId("doc-aadhaar").getByRole("button", { name: "Replace" }).click();
  await page.getByTestId("file-input").setInputFiles(file);
  await page.getByTestId("doc-aadhaar").getByRole("button", { name: "Verify" }).click();
  await expect(page.getByTestId("doc-aadhaar").getByText("Verified", { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/Completion: [1-9]\d*%/)).toBeVisible();

  // --- application status
  await page.getByRole("button", { name: "Update status" }).click();
  await page.getByRole("dialog").getByLabel("New status").selectOption("Verification Pending");
  await page.getByRole("dialog").getByLabel("Remarks").fill("Docs under review");
  await page.getByRole("dialog").getByRole("button", { name: "Update status" }).click();
  await expect(page.getByText("Status updated")).toBeVisible();
  await expect(page.getByText(/In Process → Verification Pending/)).toBeVisible();

  // --- EMI with overdue date
  await page.getByRole("button", { name: "Add EMI" }).click();
  await page.getByLabel("First EMI date *").fill(iso(-12));
  await page.getByLabel("EMI amount (₹) *").fill("2500.75");
  await page.getByRole("dialog").getByRole("button", { name: "Add EMI" }).click();
  await expect(page.getByText("EMI #1 · ₹2,500.75")).toBeVisible();
  await expect(page.getByText(/12 days overdue/)).toBeVisible();

  // --- partial collection with transaction id (recorded as pending, applied only after verification)
  const inquiryUrl = page.url();
  await page.getByRole("button", { name: "Record payment" }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByRole("radio", { name: /Part paid/ }).check(); // amount is locked to the balance under "Full payment"
  await dlg.getByLabel("Current payment amount (₹) *").fill("500.25");
  await dlg.getByLabel("Payment method *").selectOption("UPI");
  await dlg.getByLabel("Payment platform *").fill("PhonePe");
  await dlg.getByRole("button", { name: "Submit for verification" }).click();
  await expect(dlg.getByRole("alert")).toContainText(/Transaction ID is required/);
  await dlg.getByLabel("Transaction ID / UTR *").fill(`UPI${sfx}`);
  await dlg.getByRole("button", { name: "Submit for verification" }).click();
  await expect(page.getByText("Payment recorded and sent for verification")).toBeVisible();
  await expect(page.getByText(/Paid ₹0.00/)).toBeVisible(); // not counted until verified

  // --- admin verifies the payment; only then does the balance change
  page.once("dialog", (d) => d.accept());
  await page.goto("/collections?tab=payments");
  await page.locator("tr", { hasText: name }).getByRole("button", { name: "Verify" }).click();
  await expect(page.getByText("Payment verified")).toBeVisible();
  await page.goto(inquiryUrl);
  await expect(page.getByText(/Paid ₹500.25/)).toBeVisible();

  // --- defaulters by PAN (admin sees full PAN)
  await page.goto("/collections?tab=defaulters");
  await page.getByLabel("Search by PAN").fill(pan);
  await expect(page.getByRole("link", { name }).first()).toBeVisible();
  await expect(page.getByText(pan).first()).toBeVisible();
  await expect(page.getByText("₹2,000.50").first()).toBeVisible();
  await page.getByLabel("Search by PAN").fill("ZZZZZ0000Z");
  await expect(page.getByText("No defaulters")).toBeVisible();

  // --- inquiry list search + daily collections CSV export
  await page.goto(`/inquiries?q=${encodeURIComponent(name)}`);
  await expect(page.getByRole("link", { name: /INQ-/ }).first()).toBeVisible();
  await page.goto("/daily-collections");
  await expect(page.getByText("Payment transactions")).toBeVisible();
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Export CSV" }).click()]);
  expect(dl.suggestedFilename()).toMatch(/^daily-collections_/);
  void detailUrl;
});
