import "server-only";
import type { z } from "zod";
import { audit, db, COL, nowIso, plain } from "./base";
import { ApiError, badRequest, notFound } from "@/lib/auth/guard";
import { can } from "@/lib/auth/permissions";
import type { SessionUser } from "@/lib/auth/session";
import type { BankAccountDoc, ChequeDoc } from "@/lib/types";
import { addHistory, getInquiryRaw } from "./inquiries";
import {
  CHEQUE_TRANSITIONS, last4, maskAccountNumber,
  type bankAccountCreateSchema, type bankAccountPatchSchema, type chequeCreateSchema, type chequePatchSchema,
} from "@/lib/validators/bank";

type Transition = { from: string | null; to: string; by: string; byName: string; at: string; note?: string };
type ChequeRaw = ChequeDoc & { statusHistory?: Transition[] };

const canSeeFull = (actor: SessionUser) => can(actor, "bank.view_full");

/** Account numbers leave the server in full only for callers with bank.view_full (admins have every permission). */
function presentAccount(actor: SessionUser, a: BankAccountDoc) {
  const { accountNumber, ...rest } = a;
  return {
    ...rest,
    accountNumberMasked: maskAccountNumber(accountNumber),
    last4: last4(accountNumber),
    ...(canSeeFull(actor) ? { accountNumber } : {}),
  };
}
const presentCheque = (c: ChequeRaw) => ({ ...c, statusHistory: c.statusHistory ?? [] });
const byCreated = <T extends { createdAt: string }>(a: T, b: T) => a.createdAt.localeCompare(b.createdAt);

async function writableInquiry(actor: SessionUser, inquiryId: string) {
  const inq = await getInquiryRaw(actor, inquiryId); // 404 when not assigned to the agent
  if (inq.archived) throw badRequest("Inquiry is archived");
  return inq;
}

async function loadAccount(actor: SessionUser, id: string) {
  const s = await db().collection(COL.bankAccounts).doc(id).get();
  if (!s.exists) throw notFound("Bank account not found");
  const acc = plain<BankAccountDoc>(s.data(), s.id);
  await getInquiryRaw(actor, acc.inquiryId); // scope: agents only reach their own inquiries
  return acc;
}

export async function listBankAccounts(actor: SessionUser, inquiryId: string) {
  await getInquiryRaw(actor, inquiryId);
  const [accs, chqs] = await Promise.all([
    db().collection(COL.bankAccounts).where("inquiryId", "==", inquiryId).get(),
    db().collection(COL.cheques).where("inquiryId", "==", inquiryId).get(),
  ]);
  const cheques = chqs.docs.map((d) => plain<ChequeRaw>(d.data(), d.id)).sort(byCreated);
  const items = accs.docs.map((d) => plain<BankAccountDoc>(d.data(), d.id)).sort(byCreated)
    .map((a) => ({ ...presentAccount(actor, a), cheques: cheques.filter((c) => c.bankAccountId === a.id).map(presentCheque) }));
  return { items };
}

export async function createBankAccount(actor: SessionUser, inquiryId: string, input: z.infer<typeof bankAccountCreateSchema>) {
  const inq = await writableInquiry(actor, inquiryId);
  // One account per type per inquiry: the type is part of the document id so the transaction can enforce it.
  const ref = db().collection(COL.bankAccounts).doc(`${inq.id}_${input.accountType}`);
  const now = nowIso();
  const doc: Omit<BankAccountDoc, "id"> = {
    inquiryId: inq.id, customerId: inq.customerId, customerName: inq.customerName, assignedAgentId: inq.assignedAgentId,
    accountType: input.accountType, bankName: input.bankName, accountHolder: input.accountHolder, accountNumber: input.accountNumber,
    ifsc: input.ifsc, branch: input.branch, createdBy: actor.uid, createdByName: actor.name, createdAt: now, updatedAt: now,
  };
  await db().runTransaction(async (tx) => {
    if ((await tx.get(ref)).exists) throw new ApiError(409, `A ${input.accountType} account is already recorded for this customer`);
    tx.set(ref, doc);
  });
  await audit(actor, "bank.account.create", "bankAccount", ref.id, `${input.accountType} account added for ${inq.customerName} (${input.bankName} ••${last4(input.accountNumber)})`, { inquiryId: inq.id, accountType: input.accountType, last4: last4(input.accountNumber) });
  await addHistory(inq.id, actor, "bank", `${input.accountType} bank account added (${input.bankName})`);
  return { ...presentAccount(actor, { id: ref.id, ...doc }), cheques: [] };
}

export async function updateBankAccount(actor: SessionUser, id: string, input: z.infer<typeof bankAccountPatchSchema>) {
  const acc = await loadAccount(actor, id);
  await writableInquiry(actor, acc.inquiryId);
  const patch = { ...input, updatedAt: nowIso() };
  await db().collection(COL.bankAccounts).doc(id).update(patch);
  const next = { ...acc, ...patch };
  await audit(actor, "bank.account.update", "bankAccount", id, `${acc.accountType} account updated for ${acc.customerName} (••${last4(next.accountNumber)})`, {
    inquiryId: acc.inquiryId, fields: Object.keys(input), last4: last4(next.accountNumber), accountNumberChanged: input.accountNumber !== undefined,
  });
  return presentAccount(actor, next);
}

export async function createCheque(actor: SessionUser, accountId: string, input: z.infer<typeof chequeCreateSchema>) {
  const acc = await loadAccount(actor, accountId);
  const inq = await writableInquiry(actor, acc.inquiryId);
  const ref = db().collection(COL.cheques).doc(`${acc.id}_${input.chequeNo}`); // unique per (account, cheque no)
  const now = nowIso();
  const doc: Omit<ChequeRaw, "id"> = {
    inquiryId: inq.id, bankAccountId: acc.id, customerId: inq.customerId, customerName: inq.customerName, assignedAgentId: inq.assignedAgentId,
    chequeNo: input.chequeNo, chequeDate: input.chequeDate ?? null, amountMinor: input.amount ?? null, purpose: input.purpose, status: "Held",
    remarks: input.remarks, createdBy: actor.uid, createdByName: actor.name, createdAt: now, updatedAt: now,
    statusHistory: [{ from: null, to: "Held", by: actor.uid, byName: actor.name, at: now }],
  };
  await db().runTransaction(async (tx) => {
    if ((await tx.get(ref)).exists) throw new ApiError(409, `Cheque ${input.chequeNo} is already recorded for this account`);
    tx.set(ref, doc);
  });
  await audit(actor, "bank.cheque.create", "cheque", ref.id, `Cheque ${input.chequeNo} recorded for ${inq.customerName} (${acc.accountType} ••${last4(acc.accountNumber)})`, { inquiryId: inq.id, bankAccountId: acc.id, chequeNo: input.chequeNo, last4: last4(acc.accountNumber) });
  return presentCheque({ id: ref.id, ...doc });
}

export async function updateCheque(actor: SessionUser, id: string, input: z.infer<typeof chequePatchSchema>) {
  const ref = db().collection(COL.cheques).doc(id);
  const first = await ref.get();
  if (!first.exists) throw notFound("Cheque not found");
  await getInquiryRaw(actor, (first.data() as ChequeDoc).inquiryId); // scope
  await writableInquiry(actor, (first.data() as ChequeDoc).inquiryId);
  const out = await db().runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const c = plain<ChequeRaw>(s.data(), s.id);
    const now = nowIso();
    const { status, amount, ...rest } = input;
    const detailKeys = Object.keys(rest).filter((k) => k !== "remarks");
    if ((c.status === "Cleared" || c.status === "Returned") && (detailKeys.length || amount !== undefined)) throw new ApiError(409, `A ${c.status.toLowerCase()} cheque can only have its remarks changed`);
    const patch: Record<string, unknown> = { ...rest, updatedAt: now };
    if (amount !== undefined) patch.amountMinor = amount;
    if (rest.chequeDate !== undefined) patch.chequeDate = rest.chequeDate;
    let history = c.statusHistory ?? [];
    if (status !== undefined) {
      if (!CHEQUE_TRANSITIONS[c.status].includes(status)) throw new ApiError(409, `A ${c.status} cheque cannot move to ${status}`);
      patch.status = status;
      history = [...history, { from: c.status, to: status, by: actor.uid, byName: actor.name, at: now, ...(rest.remarks ? { note: rest.remarks } : {}) }];
      patch.statusHistory = history;
    }
    tx.update(ref, patch);
    return { before: c, next: { ...c, ...patch, statusHistory: history } as ChequeRaw };
  });
  const acc = await db().collection(COL.bankAccounts).doc(out.before.bankAccountId).get();
  const l4 = acc.exists ? last4((acc.data() as BankAccountDoc).accountNumber) : "";
  await audit(actor, "bank.cheque.update", "cheque", id,
    input.status ? `Cheque ${out.before.chequeNo} ${out.before.status} → ${input.status}` : `Cheque ${out.before.chequeNo} updated`,
    { inquiryId: out.before.inquiryId, bankAccountId: out.before.bankAccountId, fields: Object.keys(input), ...(input.status ? { from: out.before.status, to: input.status } : {}), last4: l4 });
  return presentCheque(out.next);
}
