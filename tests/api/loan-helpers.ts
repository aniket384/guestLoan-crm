import { expect } from "vitest";
import { ADMIN, Client, uniq } from "./helpers";

/** Business-timezone (IST) calendar day, shifted by n days — matches the server's `today`. */
export const istDay = (n = 0) => {
  const base = new Date(Date.now() + n * 86400000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(base);
};

export const BASE_PERMS = ["inquiry.view", "inquiry.create", "inquiry.edit", "application.view", "collections.view"];

export async function loginAdmin() {
  const admin = new Client();
  expect((await admin.login(ADMIN.email, ADMIN.password)).status).toBe(200);
  return admin;
}

export async function makeAgent(admin: Client, tag: string, permissions: string[]) {
  const email = `ln_${tag}_${uniq()}@test.com`;
  const r = await admin.post("/api/agents", { name: `Loan ${tag} ${uniq()}`, email, password: "AgentPass123", permissions });
  expect(r.status).toBe(200);
  const c = new Client();
  expect((await c.login(email, "AgentPass123")).status).toBe(200);
  return { client: c, uid: r.data.uid as string, email };
}

/** Creates an inquiry (as `owner`) and moves it to the given status as admin. */
export async function makeInquiry(admin: Client, owner: Client, status: string = "Approved") {
  const s = uniq();
  const inq = await owner.post("/api/inquiries", {
    customer: { name: `Loan Cust ${s}`, email: `loan_${s}@mail.com`, phone: "9000022222", address: "9 Loan Street, Pune" }, remarks: "loan test",
  });
  expect(inq.status).toBe(200);
  const id = inq.data.id as string;
  if (status !== "In Process") expect((await admin.post(`/api/inquiries/${id}/status`, { status, remarks: "approved for loan tests" })).status).toBe(200);
  return id;
}

export type LoanTerms = { loanAmount?: string; disbursedAmount?: string; rate?: number; tenure?: number; firstEmiDate?: string; disbursementDate?: string; fee?: string };
export async function makeLoan(admin: Client, inquiryId: string, t: LoanTerms = {}) {
  const r = await admin.post("/api/loans", {
    inquiryId, loanAmount: t.loanAmount ?? "120000", disbursedAmount: t.disbursedAmount ?? String(Number(t.loanAmount ?? "120000") - Number(t.fee ?? "1200")), disbursementDate: t.disbursementDate ?? istDay(-1),
    processingFee: t.fee ?? "1200", annualRatePct: t.rate ?? 12, tenureMonths: t.tenure ?? 12, firstEmiDate: t.firstEmiDate ?? istDay(10),
  });
  expect(r.status).toBe(200);
  return r.data as { id: string; loanNo: string };
}

/** Records a collection and, if the app has a verification step, verifies it. Returns the collection id. */
export async function pay(admin: Client, emiId: string, amount: string, opts: { verify?: boolean } = {}) {
  const r = await admin.post("/api/collections", { emiId, amount, collectedDate: istDay(0), transactionId: `TXN${uniq()}${uniq()}`, platform: "UPI", paymentMode: "UPI", remarks: "loan test" });
  expect(r.status).toBe(200);
  const id = r.data.id as string;
  if (opts.verify !== false) {
    const v = await admin.post(`/api/payments/${id}/verify`, {});
    expect([200, 404]).toContain(v.status); // 404 = verification endpoint not present (instant posting)
  }
  return id;
}

export const loanDetail = async (c: Client, id: string) => (await c.get(`/api/loans/${id}`)).data;
