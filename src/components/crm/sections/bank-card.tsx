"use client";
import { useState } from "react";
import { Landmark, Pencil, Plus } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge, type Tone } from "@/components/ui/badge";
import { Modal } from "@/components/ui/dialog";
import { Field } from "@/components/ui/label";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/states";
import { useFetch } from "@/components/crm/use-fetch";
import { api, act } from "@/lib/api-client";
import { fmtDate } from "@/lib/dates";
import { formatMinor } from "@/lib/money";
import type { XPerms } from "./types";

type ChequeStatus = "Held" | "Presented" | "Cleared" | "Returned";
type Cheque = { id: string; chequeNo: string; chequeDate: string | null; amountMinor: number | null; purpose: string; status: ChequeStatus; remarks: string };
type Account = {
  id: string; accountType: "Savings" | "Salary"; bankName: string; accountHolder: string; accountNumberMasked: string; accountNumber?: string;
  last4: string; ifsc: string; branch: string; cheques: Cheque[];
};
const NEXT: Record<ChequeStatus, ChequeStatus[]> = { Held: ["Presented", "Returned"], Presented: ["Cleared", "Returned"], Cleared: [], Returned: [] };
const TONE: Record<ChequeStatus, Tone> = { Held: "blue", Presented: "orange", Cleared: "green", Returned: "red" };
const TYPES = ["Savings", "Salary"] as const;

/** Customer bank accounts (Savings / Salary) and their cheques. Numbers are masked unless the user may view them in full. */
export function BankCard({ inquiryId, xperms, archived }: { inquiryId: string; xperms: XPerms; archived?: boolean }) {
  const { data, loading, error, reload } = useFetch<{ items: Account[] }>(xperms.bankView ? `/api/inquiries/${inquiryId}/bank-accounts` : null);
  const [acct, setAcct] = useState<{ edit: Account | null; type: "Savings" | "Salary" } | null>(null);
  const [chq, setChq] = useState<Account | null>(null);
  const [move, setMove] = useState<{ c: Cheque; to: ChequeStatus } | null>(null);
  if (!xperms.bankView) return null;
  const items = data?.items ?? [];
  const canEdit = xperms.bankManage && !archived;
  const missing = TYPES.filter((t) => !items.some((a) => a.accountType === t));
  return (
    <Card>
      <CardHeader title="Bank accounts & cheques" description="Customer's Savings and Salary accounts and the cheques held against them"
        action={canEdit && missing.length ? <Button size="sm" variant="secondary" onClick={() => setAcct({ edit: null, type: missing[0] })}><Plus className="h-3.5 w-3.5" /> Add account</Button> : undefined} />
      {loading && !data ? <div className="space-y-2 p-5"><Skeleton className="h-6 w-full" /><Skeleton className="h-6 w-2/3" /></div>
        : error ? <p role="alert" className="px-5 py-6 text-sm text-red-600">{error}</p>
        : !items.length ? <p className="px-5 py-8 text-center text-sm text-slate-500">No bank account recorded yet.</p>
        : (
          <div className="divide-y divide-slate-100">
            {items.map((a) => (
              <section key={a.id} className="space-y-3 px-4 py-4 sm:px-5" aria-label={`${a.accountType} account`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-900"><Landmark className="h-4 w-4 text-slate-400" /> {a.accountType} A/c · {a.bankName}</p>
                    <p className="mt-0.5 text-xs text-slate-500">{a.accountHolder} · A/c {a.accountNumber ?? a.accountNumberMasked} · IFSC {a.ifsc}{a.branch ? ` · ${a.branch}` : ""}</p>
                  </div>
                  {canEdit && (
                    <div className="flex gap-2">
                      <Button size="sm" variant="secondary" onClick={() => setAcct({ edit: a, type: a.accountType })}><Pencil className="h-3.5 w-3.5" /> Edit</Button>
                      <Button size="sm" onClick={() => setChq(a)}><Plus className="h-3.5 w-3.5" /> Add cheque</Button>
                    </div>
                  )}
                </div>
                {!a.cheques.length ? <p className="text-xs text-slate-500">No cheques recorded for this account.</p> : (
                  <div className="overflow-x-auto rounded-lg border border-slate-100">
                    <table className="w-full min-w-[34rem] text-left text-sm">
                      <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                        <tr><th className="px-3 py-2">Cheque no.</th><th className="px-3 py-2">Date</th><th className="px-3 py-2">Amount</th><th className="px-3 py-2">Purpose</th><th className="px-3 py-2">Status</th>{canEdit && <th className="px-3 py-2"><span className="sr-only">Actions</span></th>}</tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {a.cheques.map((c) => (
                          <tr key={c.id}>
                            <td className="px-3 py-2 font-medium text-slate-900">{c.chequeNo}</td>
                            <td className="px-3 py-2 text-slate-600">{c.chequeDate ? fmtDate(c.chequeDate) : "—"}</td>
                            <td className="px-3 py-2 text-slate-600">{c.amountMinor != null ? formatMinor(c.amountMinor) : "—"}</td>
                            <td className="px-3 py-2 text-slate-600">{c.purpose}</td>
                            <td className="px-3 py-2"><Badge tone={TONE[c.status]}>{c.status}</Badge></td>
                            {canEdit && (
                              <td className="px-3 py-2">
                                <div className="flex flex-wrap justify-end gap-1.5">
                                  {NEXT[c.status].map((to) => <Button key={to} size="sm" variant="secondary" onClick={() => setMove({ c, to })}>Mark {to.toLowerCase()}</Button>)}
                                </div>
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            ))}
          </div>
        )}
      {acct && <AccountDialog key={acct.edit?.id ?? acct.type} inquiryId={inquiryId} edit={acct.edit} type={acct.type} free={missing} onClose={() => setAcct(null)} onDone={reload} />}
      {chq && <ChequeDialog key={chq.id} account={chq} onClose={() => setChq(null)} onDone={reload} />}
      {move && <MoveDialog key={move.c.id + move.to} move={move} onClose={() => setMove(null)} onDone={reload} />}
    </Card>
  );
}

function AccountDialog({ inquiryId, edit, type, free, onClose, onDone }: {
  inquiryId: string; edit: Account | null; type: "Savings" | "Salary"; free: ("Savings" | "Salary")[]; onClose: () => void; onDone: () => void;
}) {
  const [v, setV] = useState({
    accountType: type, bankName: edit?.bankName ?? "", accountHolder: edit?.accountHolder ?? "", accountNumber: edit?.accountNumber ?? "", ifsc: edit?.ifsc ?? "", branch: edit?.branch ?? "",
  });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV((s) => ({ ...s, [k]: e.target.value }));
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const body = { bankName: v.bankName, accountHolder: v.accountHolder, ifsc: v.ifsc, branch: v.branch, ...(v.accountNumber ? { accountNumber: v.accountNumber } : {}) };
    const ok = await act(
      () => edit ? api(`/api/bank-accounts/${edit.id}`, { method: "PATCH", json: body }) : api(`/api/inquiries/${inquiryId}/bank-accounts`, { method: "POST", json: { ...body, accountType: v.accountType } }),
      edit ? "Bank account updated" : "Bank account added",
    );
    setBusy(false);
    if (ok) { onDone(); onClose(); }
  }
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title={edit ? `Edit ${edit.accountType} account` : "Add bank account"} description="Account numbers are stored securely and shown masked to most users">
      <form onSubmit={submit} className="space-y-3">
        {!edit && (
          <Field label="Account type"><Select value={v.accountType} onChange={set("accountType")}>{free.map((t) => <option key={t} value={t}>{t} A/c</option>)}</Select></Field>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Bank name"><Input required value={v.bankName} onChange={set("bankName")} /></Field>
          <Field label="Account holder"><Input required value={v.accountHolder} onChange={set("accountHolder")} /></Field>
          <Field label="Account number" hint={edit && !edit.accountNumber ? `Currently ${edit.accountNumberMasked}. Leave blank to keep it.` : "9 to 18 digits"}>
            <Input required={!edit} inputMode="numeric" autoComplete="off" value={v.accountNumber} onChange={set("accountNumber")} />
          </Field>
          <Field label="IFSC" hint="e.g. HDFC0001234"><Input required value={v.ifsc} onChange={(e) => setV((s) => ({ ...s, ifsc: e.target.value.toUpperCase() }))} /></Field>
          <Field label="Branch" className="sm:col-span-2"><Input value={v.branch} onChange={set("branch")} /></Field>
        </div>
        <div className="flex justify-end gap-2 pt-1"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" loading={busy}>{edit ? "Save changes" : "Add account"}</Button></div>
      </form>
    </Modal>
  );
}

function ChequeDialog({ account, onClose, onDone }: { account: Account; onClose: () => void; onDone: () => void }) {
  const [v, setV] = useState({ chequeNo: "", chequeDate: "", amount: "", purpose: "EMI", remarks: "" });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV((s) => ({ ...s, [k]: e.target.value }));
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const json = { chequeNo: v.chequeNo, purpose: v.purpose, remarks: v.remarks, chequeDate: v.chequeDate || null, amount: v.amount || null };
    const ok = await act(() => api(`/api/bank-accounts/${account.id}/cheques`, { method: "POST", json }), "Cheque recorded");
    setBusy(false);
    if (ok) { onDone(); onClose(); }
  }
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title="Add cheque" description={`${account.accountType} A/c · ${account.bankName} ${account.accountNumberMasked}`}>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Cheque number" hint="6 digits"><Input required inputMode="numeric" maxLength={6} value={v.chequeNo} onChange={set("chequeNo")} /></Field>
          <Field label="Cheque date"><Input type="date" value={v.chequeDate} onChange={set("chequeDate")} /></Field>
          <Field label="Amount (₹)"><Input inputMode="decimal" value={v.amount} onChange={set("amount")} /></Field>
          <Field label="Purpose" hint="e.g. EMI, Security"><Input required value={v.purpose} onChange={set("purpose")} /></Field>
        </div>
        <Field label="Remarks"><Textarea rows={2} value={v.remarks} onChange={set("remarks")} /></Field>
        <div className="flex justify-end gap-2 pt-1"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" loading={busy}>Add cheque</Button></div>
      </form>
    </Modal>
  );
}

function MoveDialog({ move, onClose, onDone }: { move: { c: Cheque; to: ChequeStatus }; onClose: () => void; onDone: () => void }) {
  const [remarks, setRemarks] = useState("");
  const [busy, setBusy] = useState(false);
  const final = move.to === "Cleared" || move.to === "Returned";
  async function go() {
    setBusy(true);
    const ok = await act(() => api(`/api/cheques/${move.c.id}`, { method: "PATCH", json: { status: move.to, ...(remarks ? { remarks } : {}) } }), `Cheque marked ${move.to.toLowerCase()}`);
    setBusy(false);
    if (ok) { onDone(); onClose(); }
  }
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title={`Mark cheque ${move.c.chequeNo} as ${move.to.toLowerCase()}?`}
      description={final ? "This is final. A cleared or returned cheque cannot be changed again." : `Current status: ${move.c.status}${move.c.amountMinor != null ? ` · ${formatMinor(move.c.amountMinor)}` : ""}`}>
      <div className="space-y-3">
        <Field label="Remarks (optional)"><Textarea rows={2} value={remarks} onChange={(e) => setRemarks(e.target.value)} /></Field>
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={go}>Confirm</Button></div>
      </div>
    </Modal>
  );
}
