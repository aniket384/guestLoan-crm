import { describe, expect, it } from "vitest";
import { formatMinor, minorToInput, parseMoneyToMinor } from "@/lib/money";
import { addDays, diffDays, fmtDate, isDateStr, todayStr } from "@/lib/dates";
import { maskPan, PAN_REGEX } from "@/lib/pan";
import { toCsv } from "@/lib/csv";
import { can, navFor, scopeAgentId } from "@/lib/auth/permissions";
import { ALL_PERMISSIONS, CHECKLIST } from "@/lib/constants";
import { addMonths, decorate } from "@/lib/services/collections";
import { buildChecklist } from "@/lib/services/documents";
import { customerPatchSchema, agentCreateSchema, collectionSchema, docReviewSchema, emiCreateSchema, inquiryCreateSchema, statusSchema } from "@/lib/validators";
import type { CustomerDoc, DocumentDoc, EmiDoc, UserDoc } from "@/lib/types";

describe("money (integer paise)", () => {
  it("parses exactly, no float drift", () => {
    expect(parseMoneyToMinor("0.1")).toBe(10);
    expect(parseMoneyToMinor("1,234.50")).toBe(123450);
    expect(parseMoneyToMinor(19.99)).toBe(1999);
    expect(parseMoneyToMinor("100")).toBe(10000);
  });
  it("rejects invalid input", () => {
    for (const bad of ["", "abc", "1.234", "-5", "1e3"]) expect(() => parseMoneyToMinor(bad)).toThrow();
  });
  it("formats Indian grouping", () => {
    expect(formatMinor(123456789)).toBe("₹12,34,567.89");
    expect(formatMinor(5)).toBe("₹0.05");
    expect(minorToInput(250075)).toBe("2500.75");
  });
});

describe("dates", () => {
  it("computes overdue days across month/year boundaries", () => {
    expect(diffDays("2026-03-01", "2026-02-27")).toBe(2);
    expect(diffDays("2027-01-01", "2026-12-31")).toBe(1);
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
  it("todayStr honours timezone", () => {
    const d = new Date("2026-06-01T20:00:00Z");
    expect(todayStr("Asia/Kolkata", d)).toBe("2026-06-02");
    expect(todayStr("UTC", d)).toBe("2026-06-01");
  });
  it("validates and formats", () => {
    expect(isDateStr("2026-02-30")).toBe(false);
    expect(isDateStr("2026-02-28")).toBe(true);
    expect(fmtDate("2026-02-28")).toBe("28/02/2026");
  });
  it("addMonths clamps month ends", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2026-11-15", 3)).toBe("2027-02-15");
    expect(addMonths("2028-01-31", 1)).toBe("2028-02-29");
  });
});

describe("PAN", () => {
  it("validates and masks", () => {
    expect(PAN_REGEX.test("ABCDE1234F")).toBe(true);
    expect(PAN_REGEX.test("abcde1234f")).toBe(false);
    expect(maskPan("ABCDE1234F")).toBe("ABXXXXX34F");
    expect(maskPan(undefined)).toBe("—");
  });
});

describe("csv", () => {
  it("escapes and neutralises formulas", () => {
    expect(toCsv(["a"], [['x,"y"'], ["=SUM(A1)"], ["-12.5"], ["@cmd"]])).toBe('a\r\n"x,""y"""\r\n\'=SUM(A1)\r\n-12.5\r\n\'@cmd');
  });
});

const user = (role: "ADMIN" | "AGENT", permissions: string[] = []) => ({ uid: "u1", role, permissions }) as UserDoc;

describe("permissions", () => {
  it("admin passes everything; agent only granted", () => {
    expect(can(user("ADMIN"), "collections.view_full_pan")).toBe(true);
    expect(can(user("AGENT", ["inquiry.view"]), "inquiry.view")).toBe(true);
    expect(can(user("AGENT", ["inquiry.view"]), "inquiry.edit")).toBe(false);
    expect(can(null, "inquiry.view")).toBe(false);
  });
  it("navigation follows permissions; admin-only items hidden from agents", () => {
    const keys = navFor(user("AGENT", ["inquiry.view", "collections.view"])).map((n) => n.key);
    expect(keys).toEqual(["dashboard", "inquiry", "daily-collections", "collections"]);
    expect(navFor(user("ADMIN")).map((n) => n.key)).toContain("agents");
    expect(keys).not.toContain("settings");
  });
  it("agent data scope is restricted to own uid", () => {
    expect(scopeAgentId(user("AGENT"))).toBe("u1");
    expect(scopeAgentId(user("ADMIN"))).toBeNull();
  });
  it("navigation has the notebook order incl. Sanction / Disbursement Mail", () => {
    const keys = navFor(user("ADMIN")).map((n) => n.key);
    expect(keys.slice(0, 7)).toEqual(["dashboard", "inquiry", "documents", "application", "sanction", "disbursement", "sales"]);
  });
  it("catalog covers the notebook examples", () => {
    for (const p of ["inquiry.view", "inquiry.create", "inquiry.edit", "documents.view", "documents.upload", "documents.verify", "application.view", "application.edit", "application.approve", "collections.view", "collections.record_payment"]) {
      expect(ALL_PERMISSIONS).toContain(p);
    }
  });
});

describe("EMI decoration", () => {
  const emi = (o: Partial<EmiDoc>): EmiDoc => ({ id: "e", dueDate: "2026-06-10", amountMinor: 100000, paidMinor: 0, open: true, ...o }) as EmiDoc;
  it("overdue days & status", () => {
    const e = decorate(emi({}), "2026-06-20");
    expect(e.overdueDays).toBe(10);
    expect(e.displayStatus).toBe("Overdue");
    expect(e.outstandingMinor).toBe(100000);
  });
  it("due today / upcoming / paid", () => {
    expect(decorate(emi({}), "2026-06-10").displayStatus).toBe("Due Today");
    expect(decorate(emi({}), "2026-06-01").displayStatus).toBe("Upcoming");
    const paid = decorate(emi({ paidMinor: 100000, open: false }), "2026-07-01");
    expect(paid.displayStatus).toBe("Paid");
    expect(paid.overdueDays).toBe(0);
  });
  it("partial payment stays overdue with reduced outstanding", () => {
    const e = decorate(emi({ paidMinor: 40000 }), "2026-06-12");
    expect(e.outstandingMinor).toBe(60000);
    expect(e.displayStatus).toBe("Overdue");
  });
});

describe("document checklist", () => {
  const cust = (o: Partial<CustomerDoc> = {}): CustomerDoc => ({ id: "c", name: "A", email: "a@b.co", phone: "9999999999", address: "addr", officeAddress: "", createdAt: "", updatedAt: "", ...o }) as CustomerDoc;
  const rec = (itemKey: string, status: DocumentDoc["status"], files = 1): DocumentDoc => ({ id: itemKey, itemKey, status, files: Array.from({ length: files }, () => ({ path: "p", name: "n", size: 1, contentType: "application/pdf", uploadedAt: "", uploadedBy: "" })) }) as DocumentDoc;
  it("matches the notebook checklist", () => {
    expect(CHECKLIST.map((c) => c.key)).toEqual(["aadhaar", "pan", "emp_id_card", "emp_offer_letter", "emp_other", "salary_slips", "bank_statements", "res_electricity", "res_rent", "email", "home_address", "office_address", "salary_date"]);
  });
  it("residence proof depends on owned/rented", () => {
    const owned = buildChecklist(cust({ residenceType: "Owned" }), []).rows.map((r) => r.key);
    expect(owned).toContain("res_electricity");
    expect(owned).not.toContain("res_rent");
    const rented = buildChecklist(cust({ residenceType: "Rented" }), []).rows.map((r) => r.key);
    expect(rented).toContain("res_rent");
    expect(rented).not.toContain("res_electricity");
  });
  it("unset residence type shows both but required for neither", () => {
    const rows = buildChecklist(cust(), []).rows;
    expect(rows.find((r) => r.key === "res_rent")?.required).toBe(false);
    expect(rows.find((r) => r.key === "res_electricity")?.required).toBe(false);
  });
  it("completion % counts verified required items; optional excluded", () => {
    const c = cust({ residenceType: "Owned", salaryDate: 5, officeAddress: "office" });
    const empty = buildChecklist(c, []);
    expect(empty.summary.completion).toBe(0);
    expect(empty.summary.required).toBe(10); // aadhaar, pan, employment (ID card OR offer letter), salary, bank, residence, email, home, office, salary date
    const some = buildChecklist(c, [rec("aadhaar", "Verified"), rec("pan", "Verified"), rec("emp_other", "Verified")]);
    expect(some.summary.verified).toBe(2);
    expect(some.summary.completion).toBe(20);
  });
  it("employment proof: ID card OR offer letter satisfies the requirement", () => {
    const c = cust({ residenceType: "Owned" });
    expect(buildChecklist(c, [rec("emp_id_card", "Verified")]).summary.verified).toBe(1);
    expect(buildChecklist(c, [rec("emp_offer_letter", "Verified")]).summary.verified).toBe(1);
    expect(buildChecklist(c, [rec("emp_offer_letter", "Verified"), rec("emp_id_card", "Verified")]).summary.verified).toBe(1);
    const base = buildChecklist(c, []).summary.pending;
    expect(buildChecklist(c, [rec("emp_offer_letter", "Pending Verification")]).summary.pending).toBe(base + 1);
    expect(buildChecklist(c, [rec("emp_offer_letter", "Pending Verification"), rec("emp_id_card", "Pending Verification")]).summary.pending).toBe(base + 1);
  });
  it("info items derive status from the customer record", () => {
    const rows = buildChecklist(cust({ salaryDate: 7 }), []).rows;
    expect(rows.find((r) => r.key === "email")?.status).toBe("Uploaded");
    expect(rows.find((r) => r.key === "office_address")?.status).toBe("Not Uploaded");
    expect(rows.find((r) => r.key === "salary_date")?.value).toBe("7");
  });
  it("tracks pending / missing", () => {
    const s = buildChecklist(cust({ residenceType: "Owned" }), [rec("aadhaar", "Pending Verification"), rec("pan", "Rejected")]).summary;
    expect(s.pending).toBeGreaterThanOrEqual(1);
    expect(s.missing).toBeGreaterThanOrEqual(1);
  });
});

describe("validators", () => {
  it("customer patch never fills defaults over existing data", () => {
    expect(customerPatchSchema.parse({ residenceType: "Owned" })).toEqual({ residenceType: "Owned" });
  });
  const customer = { name: "Asha Rao", email: "asha@x.com", phone: "9876543210", address: "1 Main Rd, Pune" };
  it("inquiry: requires the four customer fields", () => {
    expect(inquiryCreateSchema.safeParse({ customer }).success).toBe(true);
    for (const k of Object.keys(customer)) expect(inquiryCreateSchema.safeParse({ customer: { ...customer, [k]: "" } }).success).toBe(false);
    expect(inquiryCreateSchema.safeParse({ customer: { ...customer, pan: "bad" } }).success).toBe(false);
  });
  it("status must be one of the five notebook statuses", () => {
    for (const s of ["In Process", "Documentation Pending", "Verification Pending", "Approved", "Completed"]) expect(statusSchema.safeParse({ status: s }).success).toBe(true);
    expect(statusSchema.safeParse({ status: "Rejected" }).success).toBe(false);
  });
  it("collection amount converts to paise and rejects bad values", () => {
    const base = { emiId: "e", collectedDate: "2026-01-01", platform: "UPI", paymentMode: "UPI" };
    const ok = collectionSchema.parse({ ...base, amount: "1,000.05" });
    expect(ok.amount).toBe(100005);
    expect(collectionSchema.safeParse({ ...base, amount: "0" }).success).toBe(false);
    expect(collectionSchema.safeParse({ ...base, amount: "1.999" }).success).toBe(false);
    expect(collectionSchema.safeParse({ ...base, amount: "5", collectedDate: "2026-13-01" }).success).toBe(false);
  });
  it("document rejection needs a reason", () => {
    expect(docReviewSchema.safeParse({ action: "reject" }).success).toBe(false);
    expect(docReviewSchema.safeParse({ action: "reject", reason: "blurry" }).success).toBe(true);
    expect(docReviewSchema.safeParse({ action: "verify" }).success).toBe(true);
  });
  it("emi create & agent create", () => {
    expect(emiCreateSchema.parse({ inquiryId: "i", dueDate: "2026-01-05", amount: "2500.5" }).amount).toBe(250050);
    expect(agentCreateSchema.safeParse({ name: "Bo", email: "bo@x.com", password: "short" }).success).toBe(false);
  });
});
