/* Populate a TEST environment with realistic dummy data through the app's own API (as admin):
   inquiries in every status, uploaded + verified documents, applications, sanction/disbursement
   mail records, EMIs (paid / partly paid / upcoming / overdue), payments in several modes,
   fee updates, remarks and defaulters (by PAN).
   Idempotent: skips when the demo customers already exist. All demo customers use @example.com emails.
   Usage: BASE_URL=https://<host> npm run demo:data      (admin creds from .env.local)
   Remove later: archive the "Demo …" inquiries in the app. */
const BASE = process.env.BASE_URL || "http://localhost:3000";
const ADMIN = process.env.SEED_ADMIN_EMAIL, PASS = process.env.SEED_ADMIN_PASSWORD;
const AGENT_EMAIL = process.env.DEMO_AGENT_EMAIL || "animis2304@gmail.com";
const day = (d: number) => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10);

let cookie = "";
async function api(path: string, init: RequestInit & { form?: FormData } = {}) {
  const headers: Record<string, string> = { cookie };
  if (!init.form) headers["content-type"] = "application/json";
  const r = await fetch(BASE + path, { ...init, body: init.form ?? init.body, headers: { ...headers, ...(init.headers as object || {}) } });
  const set = r.headers.getSetCookie?.() ?? [];
  if (set.length) cookie = set.map((c) => c.split(";")[0]).join("; ");
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${init.method || "GET"} ${path} -> ${r.status} ${JSON.stringify(body)}`);
  return body;
}
const post = (p: string, b: unknown) => api(p, { method: "POST", body: JSON.stringify(b) });
let warnings = 0;
async function step<T>(label: string, f: () => Promise<T>): Promise<T | undefined> {
  try { return await f(); } catch (e) { warnings++; console.warn(`  ! ${label}: ${String((e as Error).message).slice(0, 220)}`); }
}
const pdf = (n: number) => { const b = new Uint8Array(2048 + n).fill(65); b.set([0x25, 0x50, 0x44, 0x46, 0x2d]); return b; };
async function upload(inqId: string, key: string, name: string) {
  const form = new FormData();
  form.set("file", new File([pdf(name.length)], name, { type: "application/pdf" }));
  return api(`/api/inquiries/${inqId}/documents/${key}`, { method: "POST", form });
}

type Case = {
  name: string; email: string; phone: string; pan: string; res: "Owned" | "Rented"; salaryDate: number; address: string; office: string;
  status: "In Process" | "Documentation Pending" | "Verification Pending" | "Approved" | "Completed";
  assign: boolean; docs: "none" | "partial" | "all"; verify: "none" | "some" | "all"; sanction?: boolean; disburse?: boolean;
  emis?: { due: number; amount: string; pay?: { amount: string; mode: string; platform: string; txn: string; daysAgo: number } }[];
};
const CASES: Case[] = [
  { name: "Demo Rahul Verma", email: "rahul.verma@example.com", phone: "9810000001", pan: "ABCPV1234A", res: "Rented", salaryDate: 1, address: "14 MG Road, Pune 411001", office: "Infosys, Hinjewadi, Pune", status: "In Process", assign: true, docs: "none", verify: "none" },
  { name: "Demo Priya Sharma", email: "priya.sharma@example.com", phone: "9810000002", pan: "BCDPS2345B", res: "Owned", salaryDate: 7, address: "22 Lake View, Bengaluru 560001", office: "Wipro, Sarjapur, Bengaluru", status: "Documentation Pending", assign: true, docs: "partial", verify: "none" },
  { name: "Demo Amit Patel", email: "amit.patel@example.com", phone: "9810000003", pan: "CDEPP3456C", res: "Rented", salaryDate: 10, address: "5 Satellite Rd, Ahmedabad 380015", office: "TCS, GIFT City, Gandhinagar", status: "Verification Pending", assign: true, docs: "all", verify: "some" },
  { name: "Demo Sneha Iyer", email: "sneha.iyer@example.com", phone: "9810000004", pan: "DEFPI4567D", res: "Owned", salaryDate: 5, address: "8 Anna Nagar, Chennai 600040", office: "Zoho, Estancia, Chennai", status: "Approved", assign: true, docs: "all", verify: "all", sanction: true,
    emis: [{ due: -60, amount: "12000", pay: { amount: "12000", mode: "UPI", platform: "UPI", txn: "UPI2026101200123", daysAgo: 58 } }, { due: -30, amount: "12000", pay: { amount: "12000", mode: "Bank Transfer", platform: "Bank Transfer", txn: "NEFT88231901", daysAgo: 29 } }, { due: 5, amount: "12000" }, { due: 35, amount: "12000" }] },
  { name: "Demo Vikram Singh", email: "vikram.singh@example.com", phone: "9810000005", pan: "EFGPS5678E", res: "Rented", salaryDate: 15, address: "31 Civil Lines, Jaipur 302006", office: "Genpact, Mahindra SEZ, Jaipur", status: "Completed", assign: true, docs: "all", verify: "all", sanction: true, disburse: true,
    emis: [{ due: -90, amount: "20000", pay: { amount: "20000", mode: "Cash", platform: "Cash", txn: "", daysAgo: 88 } }, { due: -45, amount: "20000", pay: { amount: "10000", mode: "UPI", platform: "UPI", txn: "UPI2026102700456", daysAgo: 44 } }, { due: -15, amount: "20000" }, { due: 15, amount: "20000" }] },
  { name: "Demo Neha Gupta", email: "neha.gupta@example.com", phone: "9810000006", pan: "FGHPG6789F", res: "Owned", salaryDate: 28, address: "9 Sector 21, Noida 201301", office: "HCL, Sector 126, Noida", status: "Approved", assign: true, docs: "all", verify: "all" },
  { name: "Demo Karan Mehta", email: "karan.mehta@example.com", phone: "9810000007", pan: "GHIPM7890G", res: "Rented", salaryDate: 3, address: "17 Bandra West, Mumbai 400050", office: "HDFC, Lower Parel, Mumbai", status: "Completed", assign: true, docs: "all", verify: "all", sanction: true, disburse: true,
    emis: [{ due: -120, amount: "25000", pay: { amount: "25000", mode: "Cheque", platform: "Other", txn: "CHQ004521", daysAgo: 118 } }, { due: -75, amount: "25000" }, { due: -40, amount: "25000" }, { due: -5, amount: "25000" }] },
  { name: "Demo Anjali Rao", email: "anjali.rao@example.com", phone: "9810000008", pan: "", res: "Owned", salaryDate: 20, address: "3 Jubilee Hills, Hyderabad 500033", office: "", status: "In Process", assign: false, docs: "none", verify: "none" },
];
const DOC_KEYS = (res: string) => ["aadhaar", "pan", "emp_id_card", "salary_slips", "bank_statements", res === "Owned" ? "res_electricity" : "res_rent"];

async function main() {
  if (!ADMIN || !PASS) throw new Error("SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD missing");
  console.log(`Target: ${BASE}`);
  await post("/api/auth/login", { email: ADMIN, password: PASS });
  try {
    const dir = await api("/api/directory");
    const agents = dir.items as { uid: string; name: string; email?: string }[];
    const agent = agents.find((a) => a.email === AGENT_EMAIL) ?? agents[0];
    if (!agent) throw new Error("No agent in directory");
    const settings = await api("/api/settings").catch(() => ({}));
    console.log(`Agent: ${agent.name}`);

    const existing = await api(`/api/inquiries?q=${encodeURIComponent("Demo")}&limit=100`).catch(() => ({ items: [] }));
    const have = new Set<string>((existing.items ?? []).map((i: { customerName?: string }) => i.customerName ?? ""));

    const created = new Set<string>();
    for (const c of CASES) {
      if (have.has(c.name)) { console.log(`- ${c.name}: exists, skipped`); continue; }
      console.log(`+ ${c.name} (${c.status})`);
      const inq = await post("/api/inquiries", {
        customer: { name: c.name, email: c.email, phone: c.phone, address: c.address, officeAddress: c.office, pan: c.pan, residenceType: c.res, salaryDate: c.salaryDate },
        assignedAgentId: c.assign ? agent.uid : null, remarks: `Dummy case for client testing — ${c.status}.` });
      const id = inq.id as string;
      created.add(c.name);
      await step("remark", () => post(`/api/inquiries/${id}/remarks`, { text: "Customer called to confirm documents will be shared by Friday." }));

      if (c.docs !== "none") {
        const keys = c.docs === "partial" ? ["aadhaar", "pan"] : DOC_KEYS(c.res);
        for (const k of keys) {
          const n = k === "salary_slips" || k === "bank_statements" ? 3 : 1;
          for (let i = 1; i <= n; i++) await step(`upload ${k}`, () => upload(id, k, `${k}-${i}.pdf`));
        }
      }
      if (c.verify !== "none") {
        const keys = c.verify === "some" ? ["aadhaar", "pan"] : [...DOC_KEYS(c.res), "email", "home_address", "office_address", "salary_date"];
        for (const k of keys) await step(`verify ${k}`, () => api(`/api/inquiries/${id}/documents/${k}`, { method: "PATCH", body: JSON.stringify({ action: "verify" }) }));
      }
      if (c.status !== "In Process") await step("status", () => post(`/api/inquiries/${id}/status`, { status: c.status, remarks: `Moved to ${c.status} (demo data).` }));
      if (c.sanction) await step("sanction mail", () => post(`/api/mail/sanction/${id}`, { subject: `Loan sanction letter — ${c.name}`, body: `Dear ${c.name}, your loan has been sanctioned. Please find the sanction terms attached.`, remarks: "Sent by demo seed" }));
      if (c.disburse) await step("disbursement mail", () => post(`/api/mail/disbursement/${id}`, { subject: `Loan disbursement confirmation — ${c.name}`, body: `Dear ${c.name}, the loan amount has been disbursed to your account.`, remarks: "Sent by demo seed" }));

      let n = 1;
      for (const e of c.emis ?? []) {
        const created = await step("emi", () => post("/api/emis", { inquiryId: id, dueDate: day(e.due), amount: e.amount, installmentNo: n }));
        n++;
        const emiId = (created as { ids?: string[]; id?: string } | undefined)?.ids?.[0] ?? (created as { id?: string } | undefined)?.id;
        if (e.pay && emiId) await step("payment", async () => {
          const rec = await post("/api/collections", { emiId, amount: e.pay!.amount, collectedDate: day(-e.pay!.daysAgo), transactionId: e.pay!.txn, platform: e.pay!.platform, paymentMode: e.pay!.mode, remarks: "Collected (demo data)" });
          await post(`/api/payments/${rec.id}/verify`, {}); // payments count only once verified
        });
        else if (e.pay) { warnings++; console.warn("  ! could not read EMI id from response; payment skipped"); }
      }
    }

    // ---- Phase 2 extras: loans, case status, rejection, bank accounts/cheques, calls, PTP, visits (idempotent: 409/400 on repeat are ignored) ----
    const all = await api(`/api/inquiries?q=${encodeURIComponent("Demo")}&limit=100`).catch(() => ({ items: [] }));
    // Extras apply only to customers created in THIS run (re-running never duplicates history, calls or visits). DEMO_FORCE_EXTRAS=1 applies them once to already-existing demo customers.
    const byName = (n: string) => (all.items as { id: string; customerName: string }[]).find((i) => i.customerName === n && (created.has(n) || process.env.DEMO_FORCE_EXTRAS === "1"));
    const settings2 = await api("/api/settings").catch(() => ({ callStatuses: ["Connected"], callFeedback: [] as string[], rejectionReasons: ["Other"] }));
    const quiet = async (label: string, f: () => Promise<unknown>) => { try { await f(); console.log(`  + ${label}`); } catch (e) { if (!/ 40[09] /.test(String((e as Error).message))) console.warn(`  ! ${label}: ${String((e as Error).message).slice(0, 160)}`); } };

    const neha = byName("Demo Neha Gupta");
    if (neha) await quiet("loan for Neha (6 months, flat 12%)", () => post("/api/loans", { inquiryId: neha.id, loanAmount: "90000", disbursedAmount: "88200", disbursementDate: day(-5), processingFee: "1800", annualRatePct: 12, tenureMonths: 6, firstEmiDate: day(25) }));
    for (const [n, status, details] of [
      ["Demo Sneha Iyer", "ACTIVE", {}], ["Demo Vikram Singh", "ACTIVE", {}], ["Demo Karan Mehta", "ACTIVE", {}],
    ] as const) { const i = byName(n); if (i) await quiet(`case ${n} -> ${status}`, () => post(`/api/inquiries/${i.id}/case`, { status, remarks: "Account activated (demo)", details })); }
    const karan = byName("Demo Karan Mehta");
    if (karan) await quiet("case Karan -> RELOAN", () => post(`/api/inquiries/${karan.id}/case`, { status: "RELOAN", remarks: "Customer asked for a fresh loan", details: { reloan: { newLoanRequirement: "150000", reloanDate: day(0), remarks: "Top-up requested (demo)" } } }));
    const vik = byName("Demo Vikram Singh");
    if (vik) await quiet("case Vikram -> PART_CLOSED", () => post(`/api/inquiries/${vik.id}/case`, { status: "PART_CLOSED", remarks: "Partial settlement approved", details: { partClosed: { amount: "25000", remaining: "35000", remarks: "Settled 25k on 14th (demo)" } } }));
    const anj = byName("Demo Anjali Rao");
    if (anj) await quiet("reject Anjali", () => post(`/api/inquiries/${anj.id}/reject`, { reason: (settings2.rejectionReasons as string[])[0], remarks: "Income below threshold (demo)" }));

    const sneha = byName("Demo Sneha Iyer");
    if (sneha) {
      await quiet("Sneha savings account", async () => {
        const a = await post(`/api/inquiries/${sneha.id}/bank-accounts`, { accountType: "Savings", bankName: "HDFC Bank", accountHolder: "Sneha Iyer", accountNumber: "50100234567891", ifsc: "HDFC0001234", branch: "Anna Nagar" });
        await post(`/api/bank-accounts/${a.id}/cheques`, { chequeNo: "004521", chequeDate: day(15), amount: "12000", purpose: "EMI" });
      });
      await quiet("Sneha salary account", () => post(`/api/inquiries/${sneha.id}/bank-accounts`, { accountType: "Salary", bankName: "ICICI Bank", accountHolder: "Sneha Iyer", accountNumber: "012345678901", ifsc: "ICIC0000123", branch: "Estancia" }));
    }
    if (karan) {
      for (const [i, c] of [{ status: (settings2.callStatuses as string[])[0], feedback: (settings2.callFeedback as string[])[0] ?? "", remarks: "Customer says salary delayed" }, { status: (settings2.callStatuses as string[])[1] ?? (settings2.callStatuses as string[])[0], feedback: (settings2.callFeedback as string[])[2] ?? "", remarks: "No answer, retry tomorrow" }].entries())
        await quiet(`call ${i + 1} for Karan`, () => post("/api/calls", { inquiryId: karan.id, callStatus: c.status, feedback: c.feedback, followUpDate: day(i + 1), remarks: c.remarks }));
      await quiet("PTP for Karan's overdue EMI", async () => {
        const emis = await api(`/api/emis?inquiryId=${karan.id}&status=overdue`);
        const e = (emis.items as { id: string; outstandingMinor: number }[])[0];
        if (e) await post("/api/ptp", { emiId: e.id, ptpDate: day(3), promisedAmount: "10000", remarks: "Customer promised payment on salary day (demo)" });
      });
      await quiet("field visit for Karan", () => post("/api/visits", { inquiryId: karan.id, agentId: agent.uid, scheduledFor: day(1) }));
    }

    const fees = await api("/api/fee-updates?limit=100").catch(() => ({ items: [] }));
    const haveFee = new Set<string>((fees.items ?? []).map((f: { title?: string }) => f.title ?? ""));
    for (const f of [
      { title: "Demo: Annual processing fee revision", due: 12, done: false }, { title: "Demo: Interest rate reset notice", due: -3, done: false }, { title: "Demo: Insurance premium update", due: -20, done: true },
    ]) {
      if (haveFee.has(f.title)) continue;
      const created = await step("fee update", () => post("/api/fee-updates", { title: f.title, dueDate: day(f.due), remarks: "Demo reminder" }));
      const fid = (created as { id?: string } | undefined)?.id;
      if (f.done && fid) await step("fee complete", () => api(`/api/fee-updates/${fid}`, { method: "PATCH", body: JSON.stringify({ updatedDate: day(-18), remarks: "Updated (demo)" }) }));
    }
    void settings;
    console.log(warnings ? `Done with ${warnings} warning(s) — see lines starting with "!".` : "Done. No warnings.");
  } finally {
    await api("/api/auth/logout", { method: "POST" }).catch(() => {});
  }
}
main().then(() => process.exit(0)).catch((e) => { console.error(String(e.message || e)); process.exit(1); });
