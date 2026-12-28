"use client";
import { ListNotice, useLimit, type PageMeta } from "@/components/crm/list-notice";
import { useMemo, useState } from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { BellRing, CalendarClock, CalendarPlus, FileText, History, Plus, Search, Trash2 } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Modal } from "@/components/ui/dialog";
import { Field } from "@/components/ui/label";
import { StatusBadge } from "@/components/ui/badge";
import { Empty } from "@/components/ui/states";
import { DataTable } from "@/components/crm/data-table";
import { canEditEmi, PtpDialog, RecordPaymentDialog } from "@/components/crm/emi-dialogs";
import { useDebounced, useFetch } from "@/components/crm/use-fetch";
import { api, act } from "@/lib/api-client";
import { formatMinor, minorToInput } from "@/lib/money";
import { fmtDate } from "@/lib/dates";
import { cn } from "@/lib/utils";
import type { EmiView } from "@/lib/services/collections";
import type { CollectionDoc } from "@/lib/types";
import type { PaymentRow } from "@/lib/services/payments";

type Perms = { record: boolean; manage: boolean; fees: boolean; payView: boolean; payVerify: boolean; payReverse: boolean; ptp: boolean };
type EmiPage = { items: EmiView[]; nextCursor: string | null; today: string };
const TABS = [["emi", "EMI records"], ["payments", "Payment verification"], ["reminders", "Reminders"], ["defaulters", "Defaulters"], ["fees", "Fee updates"]] as const;

export function CollectionManager({ initialTab, initialStatus, isAdmin, perms }: { initialTab: string; initialStatus: string; isAdmin: boolean; perms: Perms }) {
  const [tab, setTab] = useState<string>(TABS.some((t) => t[0] === initialTab) ? initialTab : initialStatus === "due_today" ? "reminders" : "emi");
  return (
    <div className="space-y-4">
      <div role="tablist" className="flex gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
        {TABS.filter(([k]) => k !== "payments" || perms.payView).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={cn("flex-1 whitespace-nowrap rounded-lg px-4 py-2 text-sm font-medium transition-colors", tab === k ? "bg-indigo-700 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100")}>{l}</button>
        ))}
      </div>
      {tab === "emi" && <EmiTab initialStatus={initialStatus} isAdmin={isAdmin} perms={perms} />}
      {tab === "payments" && perms.payView && <PaymentsTab perms={perms} />}
      {tab === "reminders" && <RemindersTab perms={perms} />}
      {tab === "defaulters" && <DefaultersTab />}
      {tab === "fees" && <FeesTab canManage={perms.fees} />}
    </div>
  );
}

function useEmiActions(perms: Perms, reload: () => void) {
  const [pay, setPay] = useState<EmiView | null>(null);
  const [ptp, setPtp] = useState<EmiView | null>(null);
  const [hist, setHist] = useState<EmiView | null>(null);
  const [edit, setEdit] = useState<EmiView | null>(null);
  const [ev, setEv] = useState({ dueDate: "", amount: "" });
  const history = useFetch<{ items: (CollectionDoc & { verificationStatus: string; rejectionReason?: string | null; reversalReason?: string | null; hasProof?: boolean })[] }>(hist ? `/api/emis/${hist.id}` : null);
  const dialogs = (
    <>
      <RecordPaymentDialog emi={pay} onClose={() => setPay(null)} onDone={reload} />
      <PtpDialog emi={ptp} onClose={() => setPtp(null)} onDone={reload} />
      <Modal open={!!hist} onOpenChange={(o) => !o && setHist(null)} title="Payment history" description={hist ? `${hist.customerName} · EMI #${hist.installmentNo}` : ""}>
        {history.data?.items.length === 0 && <p className="text-sm text-slate-500">No payments recorded yet.</p>}
        <ul className="space-y-3">{history.data?.items.map((c) => (
          <li key={c.id} className="rounded-lg border border-slate-200 p-3 text-sm">
            <div className="flex items-center justify-between gap-2"><b className={c.verificationStatus === "VERIFIED" ? "text-emerald-700" : "text-slate-700"}>{formatMinor(c.amountMinor)}</b><span className="flex items-center gap-2 text-slate-500">{fmtDate(c.collectedDate)}<StatusBadge status={c.verificationStatus} /></span></div>
            <p className="text-xs text-slate-500">{c.paymentMode} · {c.platform}{c.transactionId ? ` · ${c.transactionId}` : ""}</p>
            {c.rejectionReason && <p className="text-xs text-red-600">Rejected: {c.rejectionReason}</p>}
            {c.reversalReason && <p className="text-xs text-slate-600">Reversed: {c.reversalReason}</p>}
            {c.hasProof && <a className="inline-flex items-center gap-1 text-xs text-indigo-700 hover:underline" href={`/api/payments/${c.id}/proof`} target="_blank" rel="noreferrer"><FileText className="h-3 w-3" /> Payment proof</a>}
            <p className="text-xs text-slate-400">Entered by {c.enteredByName}{c.remarks ? ` — ${c.remarks}` : ""}</p>
          </li>
        ))}</ul>
      </Modal>
      <Modal open={!!edit} onOpenChange={(o) => !o && setEdit(null)} title="Edit EMI" description={edit?.customerName}>
        <div className="space-y-4">
          <Field label="EMI date"><Input type="date" value={ev.dueDate} onChange={(e) => setEv({ ...ev, dueDate: e.target.value })} /></Field>
          <Field label="EMI amount (₹)"><Input inputMode="decimal" value={ev.amount} onChange={(e) => setEv({ ...ev, amount: e.target.value })} /></Field>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={() => setEdit(null)}>Cancel</Button>
            <Button onClick={async () => { const ok = await act(() => api(`/api/emis/${edit!.id}`, { method: "PATCH", json: { dueDate: ev.dueDate, amount: ev.amount } }), "EMI updated"); if (ok) { setEdit(null); reload(); } }}>Save</Button>
          </div>
        </div>
      </Modal>
    </>
  );
  const actions = (e: EmiView) => (
    <div className="flex flex-wrap items-center gap-1">
      {perms.record && e.open && <Button size="sm" variant="success" onClick={() => setPay(e)}>Collect</Button>}
      {perms.ptp && e.open && <Button size="sm" variant="ghost" aria-label="Record promise to pay" title="Record promise to pay" onClick={() => setPtp(e)}><CalendarPlus className="h-4 w-4" /></Button>}
      <Button size="sm" variant="ghost" aria-label="Payment history" onClick={() => setHist(e)}><History className="h-4 w-4" /></Button>
      {perms.manage && canEditEmi(e) && (
        <>
          <Button size="sm" variant="ghost" onClick={() => { setEdit(e); setEv({ dueDate: e.dueDate, amount: minorToInput(e.amountMinor) }); }}>Edit</Button>
          <Button size="sm" variant="ghost" aria-label="Delete EMI" onClick={async () => { if (!confirm("Delete this EMI record?")) return; const ok = await act(() => api(`/api/emis/${e.id}`, { method: "DELETE" }), "EMI deleted"); if (ok) reload(); }}><Trash2 className="h-4 w-4 text-red-600" /></Button>
        </>
      )}
    </div>
  );
  return { dialogs, actions };
}

function EmiTab({ initialStatus, isAdmin, perms }: { initialStatus: string; isAdmin: boolean; perms: Perms }) {
  const [status, setStatus] = useState(initialStatus);
  const [agentId, setAgentId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [more, setMore] = useState<{ key: string; items: EmiView[]; cursor: string | null } | null>(null);
  const url = useMemo(() => { const p = new URLSearchParams(); if (status) p.set("status", status); if (agentId) p.set("agentId", agentId); if (from) p.set("from", from); if (to) p.set("to", to); return `/api/emis?${p}`; }, [status, agentId, from, to]);
  const { data, loading, reload } = useFetch<EmiPage>(url);
  const agents = useFetch<{ items: { uid: string; name: string }[] }>(isAdmin ? "/api/directory" : null);
  const { dialogs, actions } = useEmiActions(perms, () => { setMore(null); reload(); });
  const ext = more?.key === url ? more : null;
  const rows = [...(data?.items ?? []), ...(ext?.items ?? [])];
  const cursor = ext ? ext.cursor : data?.nextCursor ?? null;

  const columns = useMemo<ColumnDef<EmiView, unknown>[]>(() => [
    { header: "Customer", cell: ({ row }) => <div><Link className="font-medium text-slate-900 hover:text-indigo-700" href={`/inquiries/${row.original.inquiryId}`}>{row.original.customerName}</Link><div className="text-xs text-slate-500">{row.original.customerPhone}</div></div> },
    { header: "EMI date", cell: ({ row }) => <div>{fmtDate(row.original.dueDate)}<div className="text-xs text-slate-500">#{row.original.installmentNo}</div></div> },
    { header: "EMI amount", cell: ({ row }) => formatMinor(row.original.amountMinor) },
    { header: "Outstanding", cell: ({ row }) => <span className={row.original.outstandingMinor ? "font-medium" : "text-slate-400"}>{formatMinor(row.original.outstandingMinor)}</span> },
    { header: "Overdue", cell: ({ row }) => row.original.overdueDays ? <span className="font-medium text-red-600">{row.original.overdueDays} days</span> : "—" },
    { header: "Status", cell: ({ row }) => <div className="space-y-1"><StatusBadge status={row.original.collectionStatus} />{row.original.pendingAmountMinor > 0 && <div className="text-[11px] text-amber-700">{formatMinor(row.original.pendingAmountMinor)} awaiting verification</div>}{row.original.ptpActive && <div className="text-[11px] text-indigo-700">Promise {fmtDate(row.original.activePtp?.date)}</div>}{row.original.ptpMissed && <div className="text-[11px] text-red-600">Promise missed</div>}</div> },
    { header: "Agent", cell: ({ row }) => row.original.assignedAgentName ?? "—" },
    { header: "", id: "a", cell: ({ row }) => actions(row.original) },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [perms]);

  return (
    <Card>
      <div className="grid gap-3 border-b border-slate-100 p-3 sm:grid-cols-2 sm:p-4 lg:grid-cols-4">
        <Select aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setMore(null); }}>
          <option value="">All EMIs</option><option value="open">Pending (all unpaid)</option><option value="upcoming">Upcoming</option><option value="due_today">Due today</option><option value="overdue">Overdue</option><option value="part_paid">Part paid</option><option value="new_ptp">New PTP</option><option value="paid">Paid</option>
        </Select>
        {isAdmin && <Select aria-label="Agent" value={agentId} onChange={(e) => { setAgentId(e.target.value); setMore(null); }}><option value="">All agents</option>{agents.data?.items.map((a) => <option key={a.uid} value={a.uid}>{a.name}</option>)}</Select>}
        <Input aria-label="From" type="date" value={from} onChange={(e) => { setFrom(e.target.value); setMore(null); }} />
        <Input aria-label="To" type="date" value={to} onChange={(e) => { setTo(e.target.value); setMore(null); }} />
      </div>
      <DataTable data={rows} columns={columns} loading={loading} emptyTitle="No EMI records" emptyHint="EMI schedules are added from an inquiry's page."
        card={(e) => (
          <div>
            <div className="flex items-start justify-between gap-2"><Link href={`/inquiries/${e.inquiryId}`} className="font-medium text-slate-900">{e.customerName}</Link><StatusBadge status={e.collectionStatus} /></div>
            <p className="mt-1 text-xs text-slate-500">EMI #{e.installmentNo} · due {fmtDate(e.dueDate)} · {e.assignedAgentName ?? "Unassigned"}</p>
            <p className="mt-1 text-sm">{formatMinor(e.amountMinor)} <span className="text-slate-500">· outstanding</span> <b>{formatMinor(e.outstandingMinor)}</b>{e.overdueDays ? <span className="font-medium text-red-600"> · {e.overdueDays}d overdue</span> : null}</p>
            <div className="mt-2">{actions(e)}</div>
          </div>
        )} />
      {cursor && <div className="border-t border-slate-100 p-3 text-center"><Button variant="secondary" onClick={async () => { const r = await api<EmiPage>(`${url}&cursor=${encodeURIComponent(cursor)}`); setMore({ key: url, items: [...(ext?.items ?? []), ...r.items], cursor: r.nextCursor }); }}>Load more</Button></div>}
      {dialogs}
    </Card>
  );
}

const PAY_FILTERS = [["PENDING_VERIFICATION", "Pending verification"], ["VERIFIED", "Verified"], ["REJECTED", "Rejected"], ["REVERSED", "Reversed"], ["", "All"]] as const;

function PaymentsTab({ perms }: { perms: Perms }) {
  const [status, setStatus] = useState<string>("PENDING_VERIFICATION");
  const pg = useLimit();
  const { data, loading, error, reload } = useFetch<{ items: PaymentRow[]; meta: PageMeta }>(`/api/payments?limit=${pg.limit}${status ? `&status=${status}` : ""}`);
  const [reason, setReason] = useState<{ row: PaymentRow; kind: "reject" | "reverse"; text: string } | null>(null);
  const [busyId, setBusyId] = useState("");

  async function verify(r: PaymentRow) {
    if (!confirm(`Verify ${formatMinor(r.amountMinor)} from ${r.customerName}? It will reduce the EMI balance.`)) return;
    setBusyId(r.id);
    const ok = await act(() => api(`/api/payments/${r.id}/verify`, { method: "POST" }), "Payment verified");
    setBusyId("");
    if (ok) reload();
  }
  async function submitReason() {
    if (!reason) return;
    const ok = await act(() => api(`/api/payments/${reason.row.id}/${reason.kind}`, { method: "POST", json: { reason: reason.text } }), reason.kind === "reject" ? "Payment rejected" : "Payment reversed");
    if (ok) { setReason(null); reload(); }
  }
  const columns = useMemo<ColumnDef<PaymentRow, unknown>[]>(() => [
    { header: "Customer", cell: ({ row }) => <div><Link className="font-medium text-slate-900 hover:text-indigo-700" href={`/inquiries/${row.original.inquiryId}`}>{row.original.customerName}</Link><div className="text-xs text-slate-500">{row.original.loanNo ?? ""} EMI #{row.original.installmentNo ?? ""}</div></div> },
    { header: "Amount", cell: ({ row }) => <b>{formatMinor(row.original.amountMinor)}</b> },
    { header: "Payment", cell: ({ row }) => <div className="text-xs"><div>{fmtDate(row.original.collectedDate)} · {row.original.paymentMode}</div><div className="text-slate-500">{row.original.platform}{row.original.transactionId ? ` · ${row.original.transactionId}` : ""}</div></div> },
    { header: "Entered by", cell: ({ row }) => row.original.enteredByName },
    { header: "Proof", cell: ({ row }) => row.original.hasProof ? <a className="inline-flex items-center gap-1 text-xs text-indigo-700 hover:underline" href={`/api/payments/${row.original.id}/proof`} target="_blank" rel="noreferrer"><FileText className="h-3 w-3" /> View</a> : <span className="text-xs text-slate-400">None</span> },
    { header: "Status", cell: ({ row }) => <div><StatusBadge status={row.original.verificationStatus} />{row.original.rejectionReason && <div className="mt-1 max-w-[16rem] text-[11px] text-red-600">{row.original.rejectionReason}</div>}{row.original.reversalReason && <div className="mt-1 max-w-[16rem] text-[11px] text-slate-600">{row.original.reversalReason}</div>}</div> },
    { header: "", id: "a", cell: ({ row }) => {
      const r = row.original;
      return (
        <div className="flex flex-wrap gap-1">
          {perms.payVerify && r.verificationStatus === "PENDING_VERIFICATION" && (<>
            <Button size="sm" variant="success" loading={busyId === r.id} onClick={() => verify(r)}>Verify</Button>
            <Button size="sm" variant="secondary" onClick={() => setReason({ row: r, kind: "reject", text: "" })}>Reject</Button>
          </>)}
          {perms.payReverse && r.verificationStatus === "VERIFIED" && <Button size="sm" variant="secondary" onClick={() => setReason({ row: r, kind: "reverse", text: "" })}>Reverse</Button>}
        </div>
      );
    } },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [perms, busyId]);
  return (
    <Card>
      <div className="flex flex-wrap gap-2 border-b border-slate-100 p-3 sm:p-4">
        {PAY_FILTERS.map(([k, l]) => (
          <button key={k} onClick={() => { setStatus(k); pg.reset(); }} className={cn("rounded-full px-3 py-1 text-xs font-medium ring-1 ring-inset", status === k ? "bg-indigo-700 text-white ring-indigo-700" : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50")}>{l}</button>
        ))}
      </div>
      {error && <p role="alert" className="px-4 py-3 text-sm text-red-600">{error}</p>}
      <DataTable data={data?.items ?? []} columns={columns} loading={loading} emptyTitle={status === "PENDING_VERIFICATION" ? "Nothing waiting for verification" : "No payments"} emptyHint="Recorded payments appear here until verified."
        card={(r) => (
          <div>
            <div className="flex items-start justify-between gap-2"><Link href={`/inquiries/${r.inquiryId}`} className="font-medium text-slate-900">{r.customerName}</Link><StatusBadge status={r.verificationStatus} /></div>
            <p className="mt-1 text-sm"><b>{formatMinor(r.amountMinor)}</b> · {r.paymentMode} · {r.platform}{r.transactionId ? ` · ${r.transactionId}` : ""}</p>
            <p className="text-xs text-slate-500">{fmtDate(r.collectedDate)} · entered by {r.enteredByName}</p>
            <div className="mt-2 flex gap-1">
              {perms.payVerify && r.verificationStatus === "PENDING_VERIFICATION" && (<><Button size="sm" variant="success" onClick={() => verify(r)}>Verify</Button><Button size="sm" variant="secondary" onClick={() => setReason({ row: r, kind: "reject", text: "" })}>Reject</Button></>)}
              {perms.payReverse && r.verificationStatus === "VERIFIED" && <Button size="sm" variant="secondary" onClick={() => setReason({ row: r, kind: "reverse", text: "" })}>Reverse</Button>}
            </div>
          </div>
        )} />
      <ListNotice meta={data?.meta} onMore={pg.more} noun="payments" />
      <Modal open={!!reason} onOpenChange={(o) => !o && setReason(null)} title={reason?.kind === "reject" ? "Reject payment" : "Reverse verified payment"} description={reason ? `${reason.row.customerName} · ${formatMinor(reason.row.amountMinor)}${reason.kind === "reverse" ? ". The EMI balance will increase again." : ""}` : ""}>
        <div className="space-y-4">
          <Field label="Reason *"><Textarea rows={3} value={reason?.text ?? ""} onChange={(e) => reason && setReason({ ...reason, text: e.target.value })} data-testid="payment-reason" /></Field>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={() => setReason(null)}>Cancel</Button>
            <Button variant="destructive" disabled={(reason?.text.trim().length ?? 0) < 3} onClick={submitReason}>{reason?.kind === "reject" ? "Reject payment" : "Reverse payment"}</Button>
          </div>
        </div>
      </Modal>
    </Card>
  );
}

function ReminderList({ title, tone, status, perms }: { title: string; tone: string; status: string; perms: Perms }) {
  const { data, loading, reload } = useFetch<EmiPage>(`/api/emis?status=${status}&limit=50`);
  const { dialogs, actions } = useEmiActions(perms, reload);
  return (
    <Card className="min-w-0">
      <CardHeader title={<span className="flex items-center gap-2"><span className={cn("h-2 w-2 rounded-full", tone)} />{title}</span>} description={data ? `${data.items.length}${data.nextCursor ? "+" : ""} record(s)` : undefined} />
      {loading && !data ? <p className="p-5 text-sm text-slate-500">Loading…</p> : !data?.items.length ? <Empty title="Nothing here" /> : (
        <ul className="divide-y divide-slate-100">
          {data.items.map((e) => (
            <li key={e.id} className="px-4 py-3 sm:px-5">
              <div className="flex items-start justify-between gap-2"><span className="truncate text-sm font-medium text-slate-900">{e.customerName}</span><span className="flex items-center gap-2"><StatusBadge status={e.collectionStatus} /><span className="text-sm font-semibold">{formatMinor(e.outstandingMinor)}</span></span></div>
              <p className="text-xs text-slate-500">EMI #{e.installmentNo} · {fmtDate(e.dueDate)}{e.overdueDays ? ` · ${e.overdueDays} days overdue` : ""} · {e.assignedAgentName ?? "Unassigned"}</p>
              <div className="mt-1.5">{actions(e)}</div>
            </li>
          ))}
        </ul>
      )}
      {dialogs}
    </Card>
  );
}

function RemindersTab({ perms }: { perms: Perms }) {
  return (
    <div className="grid gap-4 xl:grid-cols-3">
      <ReminderList title="Overdue" tone="bg-red-500" status="overdue" perms={perms} />
      <ReminderList title="Due today" tone="bg-amber-500" status="due_today" perms={perms} />
      <ReminderList title="Upcoming" tone="bg-sky-500" status="upcoming" perms={perms} />
    </div>
  );
}

type Defaulter = { customerId: string; customerName: string; phone: string; panMasked: string; pan?: string | null; inquiryId: string; assignedAgentName: string | null; emiDueDate: string; overdueDays: number; overdueEmis: number; outstandingMinor: number; collectionStatus: string };

function DefaultersTab() {
  const [pan, setPan] = useState("");
  const dpan = useDebounced(pan.trim().toUpperCase(), 400);
  const pg = useLimit();
  const { data, loading, error } = useFetch<{ items: Defaulter[]; meta: PageMeta }>(`/api/defaulters?limit=${pg.limit}${dpan ? `&pan=${encodeURIComponent(dpan)}` : ""}`);
  const columns = useMemo<ColumnDef<Defaulter, unknown>[]>(() => [
    { header: "Customer", cell: ({ row }) => <Link className="font-medium text-slate-900 hover:text-indigo-700" href={`/inquiries/${row.original.inquiryId}`}>{row.original.customerName}</Link> },
    { header: "PAN", cell: ({ row }) => <span className="font-mono text-xs">{row.original.pan ?? row.original.panMasked}</span> },
    { header: "Contact", cell: ({ row }) => row.original.phone },
    { header: "EMI due date", cell: ({ row }) => fmtDate(row.original.emiDueDate) },
    { header: "Overdue", cell: ({ row }) => <span className="font-medium text-red-600">{row.original.overdueDays} days</span> },
    { header: "Outstanding", cell: ({ row }) => <b>{formatMinor(row.original.outstandingMinor)}</b> },
    { header: "Collection status", cell: ({ row }) => <StatusBadge status={row.original.collectionStatus} /> },
  ], []);
  return (
    <Card>
      <div className="border-b border-slate-100 p-3 sm:p-4">
        <div className="relative max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input aria-label="Search by PAN" placeholder="Search defaulters by PAN number" maxLength={10} className="pl-9 uppercase" value={pan} onChange={(e) => setPan(e.target.value)} />
        </div>
        <p className="mt-1.5 text-xs text-slate-500">PAN is masked unless you have the full-PAN permission. Restricted users must enter the complete PAN.</p>
      </div>
      {error && <p role="alert" className="px-4 py-3 text-sm text-red-600">{error}</p>}
      <DataTable data={data?.items ?? []} columns={columns} loading={loading} emptyTitle="No defaulters" emptyHint={dpan ? "No overdue customer matches that PAN." : "No customer currently has an overdue EMI."}
        card={(d) => (
          <Link href={`/inquiries/${d.inquiryId}`} className="block">
            <div className="flex items-start justify-between gap-2"><span className="font-medium text-slate-900">{d.customerName}</span><StatusBadge status={d.collectionStatus} /></div>
            <p className="font-mono text-xs text-slate-500">{d.pan ?? d.panMasked} · {d.phone}</p>
            <p className="mt-1 text-sm">Due {fmtDate(d.emiDueDate)} · <span className="font-medium text-red-600">{d.overdueDays}d overdue</span> · <b>{formatMinor(d.outstandingMinor)}</b></p>
          </Link>
        )} />
      <ListNotice meta={data?.meta} onMore={pg.more} noun="defaulters" />
    </Card>
  );
}

type Fee = { id: string; title: string; dueDate: string; remarks: string; status: string; updatedDate?: string; updatedByName?: string };

function FeesTab({ canManage }: { canManage: boolean }) {
  const pg = useLimit();
  const { data, loading, reload } = useFetch<{ items: Fee[]; meta: PageMeta }>(`/api/fee-updates?limit=${pg.limit}`);
  const [add, setAdd] = useState(false);
  const [done, setDone] = useState<Fee | null>(null);
  const [v, setV] = useState({ title: "", dueDate: "", remarks: "" });
  const [dv, setDv] = useState({ updatedDate: "", remarks: "" });
  return (
    <Card>
      <CardHeader title={<span className="flex items-center gap-2"><BellRing className="h-4 w-4 text-indigo-600" />Notification of fee update dates</span>} description="Upcoming fee updates also appear in the notification bell for admins."
        action={canManage ? <Button size="sm" onClick={() => setAdd(true)}><Plus className="h-3.5 w-3.5" /> Schedule fee update</Button> : undefined} />
      {loading && !data ? <p className="p-5 text-sm text-slate-500">Loading…</p> : !data?.items.length ? <Empty title="No fee updates scheduled" /> : (
        <ul className="divide-y divide-slate-100">
          {data.items.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
              <div className="min-w-0"><p className="flex items-center gap-2 text-sm font-medium text-slate-900"><CalendarClock className="h-4 w-4 text-slate-400" />{f.title}</p><p className="text-xs text-slate-500">Due {fmtDate(f.dueDate)}{f.remarks ? ` · ${f.remarks}` : ""}{f.updatedDate ? ` · Updated ${fmtDate(f.updatedDate)} by ${f.updatedByName}` : ""}</p></div>
              <div className="flex items-center gap-2">
                <StatusBadge status={f.status} />
                {canManage && f.status === "Scheduled" && (
                  <>
                    <Button size="sm" variant="secondary" onClick={() => { setDone(f); setDv({ updatedDate: new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }), remarks: "" }); }}>Mark updated</Button>
                    <Button size="sm" variant="ghost" aria-label="Remove" onClick={async () => { if (!confirm("Remove this scheduled fee update?")) return; const ok = await act(() => api(`/api/fee-updates/${f.id}`, { method: "DELETE" }), "Removed"); if (ok) reload(); }}><Trash2 className="h-4 w-4 text-red-600" /></Button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <ListNotice meta={data?.meta} onMore={pg.more} noun="fee updates" />
      <Modal open={add} onOpenChange={setAdd} title="Schedule fee update">
        <div className="space-y-4">
          <Field label="Title *"><Input value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} /></Field>
          <Field label="Fee update date *"><Input type="date" value={v.dueDate} onChange={(e) => setV({ ...v, dueDate: e.target.value })} /></Field>
          <Field label="Remarks"><Textarea rows={2} value={v.remarks} onChange={(e) => setV({ ...v, remarks: e.target.value })} /></Field>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><Button variant="secondary" onClick={() => setAdd(false)}>Cancel</Button><Button disabled={!v.title.trim() || !v.dueDate} onClick={async () => { const ok = await act(() => api("/api/fee-updates", { method: "POST", json: v }), "Fee update scheduled"); if (ok) { setAdd(false); setV({ title: "", dueDate: "", remarks: "" }); reload(); } }}>Schedule</Button></div>
        </div>
      </Modal>
      <Modal open={!!done} onOpenChange={(o) => !o && setDone(null)} title="Record fee update" description={done?.title}>
        <div className="space-y-4">
          <Field label="Updated date *"><Input type="date" value={dv.updatedDate} onChange={(e) => setDv({ ...dv, updatedDate: e.target.value })} /></Field>
          <Field label="Remarks"><Textarea rows={2} value={dv.remarks} onChange={(e) => setDv({ ...dv, remarks: e.target.value })} /></Field>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><Button variant="secondary" onClick={() => setDone(null)}>Cancel</Button><Button disabled={!dv.updatedDate} onClick={async () => { const ok = await act(() => api(`/api/fee-updates/${done!.id}`, { method: "PATCH", json: dv }), "Fee update recorded"); if (ok) { setDone(null); reload(); } }}>Save</Button></div>
        </div>
      </Modal>
    </Card>
  );
}
