"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Modal } from "@/components/ui/dialog";
import { Field } from "@/components/ui/label";
import { StatusBadge } from "@/components/ui/badge";
import { DataTable } from "@/components/crm/data-table";
import { ListNotice, useLimit, type PageMeta } from "@/components/crm/list-notice";
import { useFetch } from "@/components/crm/use-fetch";
import { api, act } from "@/lib/api-client";
import { formatMinor } from "@/lib/money";
import { fmtDate } from "@/lib/dates";
import { cn } from "@/lib/utils";
import type { PtpRow } from "@/lib/services/ptp";

const TABS = [["PENDING", "Pending"], ["MISSED", "Missed"], ["KEPT", "Kept"], ["CANCELLED", "Cancelled"], ["", "All"]] as const;

/** Follow-up / cancel dialog shared by the page and the inquiry card. */
export function PtpActionDialog({ row, onClose, onDone }: { row: PtpRow | null; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ followUpStatus: "", remarks: "" });
  const [busy, setBusy] = useState(false);
  if (!row) return null;
  const closed = row.effectiveStatus === "KEPT" || row.effectiveStatus === "CANCELLED";
  async function send(action: "follow_up" | "cancel") {
    if (action === "cancel" && !confirm("Cancel this promise?")) return;
    setBusy(true);
    const ok = await act(() => api(`/api/ptp/${row!.id}`, { method: "PATCH", json: { action, ...f } }), action === "cancel" ? "Promise cancelled" : "Follow-up saved");
    setBusy(false);
    if (ok) { setF({ followUpStatus: "", remarks: "" }); onDone(); onClose(); }
  }
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title="Promise follow-up" description={`${row.customerName} · EMI #${row.installmentNo ?? ""} · promised ${formatMinor(row.promisedAmountMinor)} on ${fmtDate(row.ptpDate)}`}>
      <div className="space-y-4">
        <div className="flex items-center gap-2 text-sm"><StatusBadge status={row.effectiveStatus} /><span className="text-slate-500">Last follow-up: {row.followUpStatus}</span></div>
        {row.history?.length ? <ul className="max-h-40 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-3 text-xs text-slate-600">{[...row.history].reverse().map((h, i) => <li key={i}><span className="text-slate-400">{fmtDate(h.at.slice(0, 10))}</span> · {h.byName}: {h.text}</li>)}</ul> : null}
        {!closed && (
          <>
            <Field label="Follow-up status"><Input value={f.followUpStatus} placeholder="e.g. Customer confirmed, will pay on Friday" onChange={(e) => setF({ ...f, followUpStatus: e.target.value })} /></Field>
            <Field label="Remarks"><Textarea rows={2} value={f.remarks} onChange={(e) => setF({ ...f, remarks: e.target.value })} /></Field>
          </>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={onClose}>Close</Button>
          {!closed && row.status === "PENDING" && <Button variant="destructive" loading={busy} onClick={() => send("cancel")}>Cancel promise</Button>}
          {!closed && <Button loading={busy} onClick={() => send("follow_up")}>Save follow-up</Button>}
        </div>
      </div>
    </Modal>
  );
}

export function PromiseManager({ initialStatus, isAdmin, canManage }: { initialStatus: string; isAdmin: boolean; canManage: boolean }) {
  const [status, setStatus] = useState(TABS.some((t) => t[0] === initialStatus) ? initialStatus : "PENDING");
  const [agentId, setAgentId] = useState("");
  const [sel, setSel] = useState<PtpRow | null>(null);
  const pg = useLimit();
  const url = `/api/ptp?limit=${pg.limit}${status ? `&status=${status}` : ""}${agentId ? `&agentId=${agentId}` : ""}`;
  const { data, loading, error, reload } = useFetch<{ items: PtpRow[]; meta: PageMeta }>(url);
  const agents = useFetch<{ items: { uid: string; name: string }[] }>(isAdmin ? "/api/directory" : null);
  const columns = useMemo<ColumnDef<PtpRow, unknown>[]>(() => [
    { header: "Customer", cell: ({ row }) => <div><Link className="font-medium text-slate-900 hover:text-indigo-700" href={`/inquiries/${row.original.inquiryId}`}>{row.original.customerName}</Link><div className="text-xs text-slate-500">{row.original.loanNo ?? row.original.inquiryNo ?? ""} · EMI #{row.original.installmentNo ?? ""}</div></div> },
    { header: "Promise date", cell: ({ row }) => fmtDate(row.original.ptpDate) },
    { header: "Promised", cell: ({ row }) => <b>{formatMinor(row.original.promisedAmountMinor)}</b> },
    { header: "Status", cell: ({ row }) => <StatusBadge status={row.original.effectiveStatus} /> },
    { header: "Follow-up", cell: ({ row }) => <span className="text-xs text-slate-600">{row.original.followUpStatus}</span> },
    { header: "Recorded by", cell: ({ row }) => <div className="text-xs">{row.original.recordedByName}<div className="text-slate-400">{fmtDate(row.original.createdAt.slice(0, 10))}</div></div> },
    { header: "", id: "a", cell: ({ row }) => <Button size="sm" variant="secondary" onClick={() => setSel(row.original)}>{canManage ? "Follow up" : "Details"}</Button> },
  ], [canManage]);
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-3 sm:p-4">
        {TABS.map(([k, l]) => (
          <button key={k} onClick={() => { setStatus(k); pg.reset(); }} className={cn("rounded-full px-3 py-1 text-xs font-medium ring-1 ring-inset", status === k ? "bg-indigo-700 text-white ring-indigo-700" : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50")}>{l}</button>
        ))}
        {isAdmin && <Select aria-label="Agent" value={agentId} onChange={(e) => setAgentId(e.target.value)} className="ml-auto w-44"><option value="">All agents</option>{agents.data?.items.map((a) => <option key={a.uid} value={a.uid}>{a.name}</option>)}</Select>}
      </div>
      {error && <p role="alert" className="px-4 py-3 text-sm text-red-600">{error}</p>}
      <DataTable data={data?.items ?? []} columns={columns} loading={loading} emptyTitle="No promises" emptyHint="Record a promise from an EMI row in Collection Management or from an inquiry."
        card={(p) => (
          <div>
            <div className="flex items-start justify-between gap-2"><Link href={`/inquiries/${p.inquiryId}`} className="font-medium text-slate-900">{p.customerName}</Link><StatusBadge status={p.effectiveStatus} /></div>
            <p className="mt-1 text-sm"><b>{formatMinor(p.promisedAmountMinor)}</b> on {fmtDate(p.ptpDate)}</p>
            <p className="text-xs text-slate-500">{p.followUpStatus} · {p.recordedByName}</p>
            <div className="mt-2"><Button size="sm" variant="secondary" onClick={() => setSel(p)}>{canManage ? "Follow up" : "Details"}</Button></div>
          </div>
        )} />
      <ListNotice meta={data?.meta} onMore={pg.more} noun="promises" />
      <PtpActionDialog row={sel} onClose={() => setSel(null)} onDone={reload} />
    </Card>
  );
}
