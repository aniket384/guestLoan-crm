/** Customer bank accounts (Savings / Salary) and cheques: validation, masking, transitions, scoping, authorization, audit. */
import { beforeAll, describe, expect, it } from "vitest";
import { ADMIN, Client, uniq } from "./helpers";
import { db } from "../../src/lib/firebase/admin";

const admin = new Client();
const agentA = new Client(); // bank.view + bank.manage, no view_full
const agentFull = new Client(); // + bank.view_full
const viewOnly = new Client(); // bank.view only
const agentB = new Client(); // unrelated agent with bank permissions
const noPerm = new Client();
const anon = new Client();
const sfx = uniq();
let inq = "";
let other = "";
const NUM = "123456789012";
const acct = (over: Record<string, unknown> = {}) => ({ accountType: "Savings", bankName: "HDFC Bank", accountHolder: "Ravi Kumar", accountNumber: NUM, ifsc: "HDFC0001234", branch: "Pune", ...over });
const chq = (n: string, over: Record<string, unknown> = {}) => ({ chequeNo: n, purpose: "EMI", amount: "15000", chequeDate: "2026-12-30", ...over });
const nextNo = (() => { let n = 100000 + Math.floor(Math.random() * 800000); return () => String(n++); })();

const mkAgent = async (key: string, permissions: string[]) => {
  const r = await admin.post("/api/agents", { name: `Bank Agent ${key} ${sfx}`, email: `bank_${key}_${sfx}@test.com`, password: "AgentPass123", permissions });
  expect(r.status).toBe(200);
  return r.data.uid as string;
};
async function mkInquiry(c: Client, n: string) {
  const r = await c.post("/api/inquiries", { customer: { name: `Bank ${n} ${sfx}`, email: `bank_${n}_${sfx}@mail.com`, phone: "9000033333", address: "7 Account Street, Pune" }, remarks: "bank test" });
  expect(r.status).toBe(200);
  return r.data.id as string;
}
const login = async (c: Client, key: string) => expect((await c.login(`bank_${key}_${sfx}@test.com`, "AgentPass123")).status).toBe(200);
const list = async (c: Client, id = inq) => (await c.get(`/api/inquiries/${id}/bank-accounts`)).data.items as { id: string; accountType: string; cheques: { id: string; status: string; chequeNo: string }[]; [k: string]: unknown }[];

beforeAll(async () => {
  expect((await admin.login(ADMIN.email, ADMIN.password)).status).toBe(200);
  const base = ["inquiry.view", "inquiry.create"];
  await mkAgent("a", [...base, "bank.view", "bank.manage"]);
  await mkAgent("f", [...base, "bank.view", "bank.manage", "bank.view_full"]);
  await mkAgent("v", [...base, "bank.view"]);
  await mkAgent("b", [...base, "bank.view", "bank.manage"]);
  await mkAgent("n", ["inquiry.view"]);
  for (const k of ["a", "f", "v", "b", "n"]) await login({ a: agentA, f: agentFull, v: viewOnly, b: agentB, n: noPerm }[k]!, k);
  inq = await mkInquiry(agentA, "a");
  other = await mkInquiry(agentB, "b");
});

describe("authentication and permissions on every endpoint", () => {
  it("anonymous callers get 401", async () => {
    const reqs = [
      anon.get(`/api/inquiries/${inq}/bank-accounts`), anon.post(`/api/inquiries/${inq}/bank-accounts`, {}),
      anon.patch("/api/bank-accounts/x", {}), anon.post("/api/bank-accounts/x/cheques", {}), anon.patch("/api/cheques/x", {}),
    ];
    for (const r of await Promise.all(reqs)) expect(r.status).toBe(401);
  });
  it("an agent without bank permissions gets 403 everywhere (before the body is read)", async () => {
    const reqs = [
      noPerm.get(`/api/inquiries/${inq}/bank-accounts`), noPerm.post(`/api/inquiries/${inq}/bank-accounts`, acct()),
      noPerm.patch("/api/bank-accounts/x", { bankName: "Nope Bank" }), noPerm.post("/api/bank-accounts/x/cheques", chq("111111")), noPerm.patch("/api/cheques/x", { remarks: "no" }),
    ];
    for (const r of await Promise.all(reqs)) expect(r.status).toBe(403);
  });
  it("bank.view alone can read but not create, edit or move anything", async () => {
    const created = await agentA.post(`/api/inquiries/${inq}/bank-accounts`, acct({ accountType: "Salary", accountNumber: "998877665544" }));
    expect(created.status).toBe(200);
    const id = created.data.id as string;
    const c = await agentA.post(`/api/bank-accounts/${id}/cheques`, chq(nextNo()));
    expect(c.status).toBe(200);
    expect((await viewOnly.get(`/api/inquiries/${inq}/bank-accounts`)).status).toBe(404); // not their inquiry: scope applies to readers too
    const own = await mkInquiry(viewOnly, "v");
    expect((await viewOnly.get(`/api/inquiries/${own}/bank-accounts`)).status).toBe(200);
    expect((await viewOnly.post(`/api/inquiries/${own}/bank-accounts`, acct())).status).toBe(403);
    expect((await viewOnly.patch(`/api/bank-accounts/${id}`, { bankName: "Other Bank" })).status).toBe(403);
    expect((await viewOnly.post(`/api/bank-accounts/${id}/cheques`, chq(nextNo()))).status).toBe(403);
    expect((await viewOnly.patch(`/api/cheques/${c.data.id}`, { status: "Presented" })).status).toBe(403);
  });
});

describe("bank accounts", () => {
  it("creates a Savings account; one per type per inquiry; the other type is still allowed", async () => {
    const own = await mkInquiry(agentA, "dup");
    const r = await agentA.post(`/api/inquiries/${own}/bank-accounts`, acct());
    expect(r.status).toBe(200);
    expect(r.data).toMatchObject({ accountType: "Savings", bankName: "HDFC Bank", ifsc: "HDFC0001234", accountHolder: "Ravi Kumar", last4: "9012", accountNumberMasked: "XXXXXX9012", cheques: [] });
    expect((await agentA.post(`/api/inquiries/${own}/bank-accounts`, acct({ bankName: "ICICI Bank" }))).status).toBe(409);
    expect((await agentA.post(`/api/inquiries/${own}/bank-accounts`, acct({ accountType: "Salary" }))).status).toBe(200);
    expect((await list(agentA, own)).map((a) => a.accountType).sort()).toEqual(["Salary", "Savings"]);
  });
  it("normalises IFSC to upper case and accepts spaces in the number", async () => {
    const own = await mkInquiry(agentA, "norm");
    const r = await agentA.post(`/api/inquiries/${own}/bank-accounts`, acct({ ifsc: "sbin0004321", accountNumber: "1234 5678 9012" }));
    expect(r.status).toBe(200);
    expect(r.data.ifsc).toBe("SBIN0004321");
    expect(r.data.last4).toBe("9012");
  });
  it("rejects invalid IFSC, account number and type with 400", async () => {
    const own = await mkInquiry(agentA, "inv");
    for (const bad of [{ ifsc: "HDFC1001234" }, { ifsc: "HD" }, { accountNumber: "12345678" }, { accountNumber: "1".repeat(19) }, { accountNumber: "12345678x" }, { accountType: "Current" }, { bankName: "" }, { accountHolder: "A" }]) {
      expect((await agentA.post(`/api/inquiries/${own}/bank-accounts`, acct(bad))).status, JSON.stringify(bad)).toBe(400);
    }
    expect((await list(agentA, own)).length).toBe(0);
  });
  it("edits an account; the type is fixed and an empty or invalid patch is rejected", async () => {
    const own = await mkInquiry(agentA, "edit");
    const id = (await agentA.post(`/api/inquiries/${own}/bank-accounts`, acct())).data.id as string;
    const r = await agentA.patch(`/api/bank-accounts/${id}`, { bankName: "ICICI Bank", branch: "Kothrud", accountType: "Salary" });
    expect(r.status).toBe(200);
    expect(r.data).toMatchObject({ bankName: "ICICI Bank", branch: "Kothrud", accountType: "Savings", last4: "9012" });
    expect((await agentA.patch(`/api/bank-accounts/${id}`, {})).status).toBe(400);
    expect((await agentA.patch(`/api/bank-accounts/${id}`, { ifsc: "bad" })).status).toBe(400);
    const n = await agentA.patch(`/api/bank-accounts/${id}`, { accountNumber: "555566667777" });
    expect(n.status).toBe(200);
    expect(n.data.last4).toBe("7777");
    expect((await agentA.patch("/api/bank-accounts/does-not-exist", { bankName: "Any Bank" })).status).toBe(404);
  });
});

describe("masking", () => {
  it("callers without bank.view_full never receive the full account number; admin and view_full do", async () => {
    const own = await mkInquiry(agentA, "mask");
    const created = await agentA.post(`/api/inquiries/${own}/bank-accounts`, acct({ accountNumber: "246813579024" }));
    expect(created.status).toBe(200);
    expect(JSON.stringify(created.data)).not.toContain("246813579024");
    const a = (await list(agentA, own))[0];
    expect(a.accountNumberMasked).toBe("XXXXXX9024");
    expect("accountNumber" in a).toBe(false);
    expect(JSON.stringify(a)).not.toContain("246813579024");
    const adm = (await list(admin, own))[0];
    expect(adm).toMatchObject({ accountNumber: "246813579024", accountNumberMasked: "XXXXXX9024" });
    // an agent holding view_full reaches the full number on their own inquiry
    const fullOwn = await mkInquiry(agentFull, "full");
    expect((await agentFull.post(`/api/inquiries/${fullOwn}/bank-accounts`, acct({ accountNumber: "135792468013" }))).status).toBe(200);
    expect((await list(agentFull, fullOwn))[0].accountNumber).toBe("135792468013");
    // the PATCH response is masked the same way
    const id = a.id;
    expect(JSON.stringify((await agentA.patch(`/api/bank-accounts/${id}`, { branch: "Baner" })).data)).not.toContain("246813579024");
  });
});

describe("cheques", () => {
  let accId = "";
  beforeAll(async () => {
    const r = await agentA.post(`/api/inquiries/${inq}/bank-accounts`, acct({ accountNumber: "111122223333" }));
    expect(r.status).toBe(200); // the shared inquiry only holds a Salary account so far
    accId = r.data.id as string;
  });
  it("records a cheque as Held with a history entry and returns it in the account list", async () => {
    const no = nextNo();
    const r = await agentA.post(`/api/bank-accounts/${accId}/cheques`, chq(no, { amount: "15,000.50" }));
    expect(r.status).toBe(200);
    expect(r.data).toMatchObject({ chequeNo: no, status: "Held", amountMinor: 1500050, purpose: "EMI", chequeDate: "2026-12-30", bankAccountId: accId });
    expect(r.data.statusHistory).toHaveLength(1);
    const acc = (await list(agentA)).find((a) => a.id === accId)!;
    expect(acc.cheques.map((c) => c.chequeNo)).toContain(no);
  });
  it("amount and date are optional", async () => {
    const r = await agentA.post(`/api/bank-accounts/${accId}/cheques`, { chequeNo: nextNo(), purpose: "Security" });
    expect(r.status).toBe(200);
    expect(r.data).toMatchObject({ amountMinor: null, chequeDate: null });
  });
  it("a duplicate cheque number on the same account is 409, even under concurrency; another account may reuse it", async () => {
    const no = nextNo();
    const rs = await Promise.all([1, 2, 3].map(() => agentA.post(`/api/bank-accounts/${accId}/cheques`, chq(no))));
    expect(rs.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    const own = await mkInquiry(agentA, "chq2");
    const acc2 = (await agentA.post(`/api/inquiries/${own}/bank-accounts`, acct())).data.id as string;
    expect((await agentA.post(`/api/bank-accounts/${acc2}/cheques`, chq(no))).status).toBe(200);
  });
  it("rejects invalid cheque numbers, amounts, dates and an unknown account", async () => {
    for (const bad of [{ chequeNo: "12345" }, { chequeNo: "1234567" }, { chequeNo: "12345a" }, { purpose: "" }, { amount: "0" }, { amount: "abc" }, { chequeDate: "30-12-2026" }]) {
      expect((await agentA.post(`/api/bank-accounts/${accId}/cheques`, chq(nextNo(), bad))).status, JSON.stringify(bad)).toBe(400);
    }
    expect((await agentA.post("/api/bank-accounts/does-not-exist/cheques", chq(nextNo()))).status).toBe(404);
  });
  it("status moves Held → Presented → Cleared and keeps every step in the history", async () => {
    const c = (await agentA.post(`/api/bank-accounts/${accId}/cheques`, chq(nextNo()))).data;
    const p = await agentA.patch(`/api/cheques/${c.id}`, { status: "Presented" });
    expect(p.status).toBe(200);
    expect(p.data.status).toBe("Presented");
    const d = await agentA.patch(`/api/cheques/${c.id}`, { status: "Cleared", remarks: "credited" });
    expect(d.status).toBe(200);
    expect(d.data.statusHistory.map((h: { to: string }) => h.to)).toEqual(["Held", "Presented", "Cleared"]);
    expect(d.data.statusHistory[2]).toMatchObject({ from: "Presented", to: "Cleared", byName: expect.stringContaining("Bank Agent a") });
  });
  it("Held can be Returned; invalid moves and final states are 409", async () => {
    const a = (await agentA.post(`/api/bank-accounts/${accId}/cheques`, chq(nextNo()))).data;
    expect((await agentA.patch(`/api/cheques/${a.id}`, { status: "Cleared" })).status).toBe(409); // Held → Cleared is not allowed
    expect((await agentA.patch(`/api/cheques/${a.id}`, { status: "Held" })).status).toBe(409); // no self move
    expect((await agentA.patch(`/api/cheques/${a.id}`, { status: "Returned", remarks: "insufficient funds" })).status).toBe(200);
    expect((await agentA.patch(`/api/cheques/${a.id}`, { status: "Presented" })).status).toBe(409); // Returned is final
    expect((await agentA.patch(`/api/cheques/${a.id}`, { amount: "100" })).status).toBe(409); // details frozen
    expect((await agentA.patch(`/api/cheques/${a.id}`, { remarks: "customer informed" })).status).toBe(200); // remarks still editable
    expect((await agentA.patch(`/api/cheques/${a.id}`, { status: "Teleported" })).status).toBe(400);
    expect((await agentA.patch(`/api/cheques/${a.id}`, {})).status).toBe(400);
    expect((await agentA.patch("/api/cheques/does-not-exist", { remarks: "x" })).status).toBe(404);
  });
  it("details can be edited while Held; the cheque number cannot change; there is no delete", async () => {
    const no = nextNo();
    const c = (await agentA.post(`/api/bank-accounts/${accId}/cheques`, chq(no))).data;
    const r = await agentA.patch(`/api/cheques/${c.id}`, { amount: "20000", purpose: "Security", chequeNo: "999999" });
    expect(r.status).toBe(200);
    expect(r.data).toMatchObject({ amountMinor: 2000000, purpose: "Security", chequeNo: no });
    expect((await agentA.del(`/api/cheques/${c.id}`)).status).toBe(405);
  });
});

describe("scope and archived inquiries", () => {
  it("an agent cannot read or change another agent's inquiry data (404)", async () => {
    const own = await mkInquiry(agentA, "scope");
    const id = (await agentA.post(`/api/inquiries/${own}/bank-accounts`, acct())).data.id as string;
    const c = (await agentA.post(`/api/bank-accounts/${id}/cheques`, chq(nextNo()))).data.id as string;
    expect((await agentB.get(`/api/inquiries/${own}/bank-accounts`)).status).toBe(404);
    expect((await agentB.post(`/api/inquiries/${own}/bank-accounts`, acct({ accountType: "Salary" }))).status).toBe(404);
    expect((await agentB.patch(`/api/bank-accounts/${id}`, { bankName: "Other Bank" })).status).toBe(404);
    expect((await agentB.post(`/api/bank-accounts/${id}/cheques`, chq(nextNo()))).status).toBe(404);
    expect((await agentB.patch(`/api/cheques/${c}`, { status: "Presented" })).status).toBe(404);
    expect((await list(admin, own)).length).toBe(1); // admin sees everything
    expect(other).toBeTruthy();
  });
  it("an archived inquiry keeps its bank data readable but read-only", async () => {
    const own = await mkInquiry(agentA, "arch");
    const id = (await agentA.post(`/api/inquiries/${own}/bank-accounts`, acct())).data.id as string;
    const c = (await agentA.post(`/api/bank-accounts/${id}/cheques`, chq(nextNo()))).data.id as string;
    expect((await admin.post(`/api/inquiries/${own}/archive`)).status).toBe(200);
    expect((await list(agentA, own)).length).toBe(1);
    expect((await agentA.post(`/api/inquiries/${own}/bank-accounts`, acct({ accountType: "Salary" }))).status).toBe(400);
    expect((await agentA.patch(`/api/bank-accounts/${id}`, { bankName: "Other Bank" })).status).toBe(400);
    expect((await agentA.post(`/api/bank-accounts/${id}/cheques`, chq(nextNo()))).status).toBe(400);
    expect((await agentA.patch(`/api/cheques/${c}`, { status: "Presented" })).status).toBe(400);
    expect((await admin.patch(`/api/cheques/${c}`, { status: "Presented" })).status).toBe(400); // admin too
  });
});

describe("audit", () => {
  it("audit entries carry the last four digits only, never the full account number", async () => {
    const own = await mkInquiry(agentA, "audit");
    const full = "908070605040";
    const created = await agentA.post(`/api/inquiries/${own}/bank-accounts`, acct({ accountNumber: full }));
    expect(created.status).toBe(200);
    const id = created.data.id as string;
    expect((await agentA.patch(`/api/bank-accounts/${id}`, { accountNumber: "112233445566", branch: "Aundh" })).status).toBe(200);
    const c = await agentA.post(`/api/bank-accounts/${id}/cheques`, chq(nextNo()));
    expect((await agentA.patch(`/api/cheques/${c.data.id}`, { status: "Presented" })).status).toBe(200);
    const snaps = await Promise.all([id, c.data.id as string].map((e) => db().collection("auditLogs").where("entityId", "==", e).get()));
    const logs = snaps.flatMap((s) => s.docs.map((d) => d.data()));
    const actions = logs.map((l) => l.action as string).sort();
    expect(actions).toEqual(["bank.account.create", "bank.account.update", "bank.cheque.create", "bank.cheque.update"]);
    const text = JSON.stringify(logs);
    expect(text).not.toContain(full);
    expect(text).not.toContain("112233445566");
    expect(logs.find((l) => l.action === "bank.account.create")!.meta).toMatchObject({ last4: "5040", accountType: "Savings" });
    expect(logs.find((l) => l.action === "bank.account.update")!.meta).toMatchObject({ last4: "5566", accountNumberChanged: true });
    // the inquiry activity feed also avoids the number
    const hist = await db().collection("inquiries").doc(own).collection("history").get();
    expect(JSON.stringify(hist.docs.map((d) => d.data()))).not.toContain(full);
  });
});
