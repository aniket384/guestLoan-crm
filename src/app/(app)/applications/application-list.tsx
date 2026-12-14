"use client";
import { ListNotice, useLimit, type PageMeta } from "@/components/crm/list-notice";
import { useMemo, useState } from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { History } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/dialog";
import { Field } from "@/components/ui/label";
import { InquiryStatusBadge } from "@/components/crm/inquiry-status-badge";
import { DataTable } from "@/components/crm/data-table";
import { useDebounced, useFetch } from "@/components/crm/use-fetch";
import { api, act } from "@/lib/api-client";
import { INQUIRY_STATUSES } from "@/lib/constants";
import { fmtDateTime } from "@/lib/dates";
import type { ApplicationRow } from "@/lib/services/applications";

type Hist = { id: string; from: string | null; to: string; remarks: string; byName: string; at: string };

export function ApplicationList({ isAdmin, canEdit, canApprove }: { isAdmin: boolean; canEdit: boolean; canApprove: boolean }) {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [agentId, setAgentId] = useState("");
  const dq = useDebounced(q);
  const pg = useLimit();
  const url = useMemo(() => { const p = new URLSearchParams(); p.set("limit", String(pg.limit)); if (dq) p.set("q", dq); if (status) p.set("status", status); if (agentId) p.set("agentId", agentId); return `/api/applications?${p}`; }, [dq, status, agentId, pg.limit]);
  const { data, loading, error, reload } = useFetch<{ items: ApplicationRow[]; meta: PageMeta }>(url);
  const agents = useFetch<{ items: { uid: string; name: string }[] }>(isAdmin ? "/api/directory" : null);
  const [edit, setEdit] = useState<ApplicationRow | null>(null);
  const [hist, setHist] = useState<ApplicationRow | null>(null);
  const history = useFetch<{ history: Hist[] }>(hist ? `/api/inquiries/${hist.id}/status` : null);
  const [sel, setSel] = useState("");
  const [rem, setRem] = useState("");
  const options = INQUIRY_STATUSES.filter((s) => canApprove || (s !== "Approved" && s !== "Completed"));

  const columns = useMemo<ColumnDef<ApplicationRow, unknown>[]>(() => [
    { header: "Inquiry", cell: ({ row }) => <Link className="font-medium text-indigo-700 hover:underline" href={`/inquiries/${row.original.id}`}>{row.original.inquiryNo}</Link> },
    { header: "Customer", cell: ({ row }) => row.original.customerName },
    { header: "Status", cell: ({ row }) => <InquiryStatusBadge status={row.original.status} rejected={row.original.rejected} reason={row.original.rejectionReason} showReason /> },
    { header: "Agent", cell: ({ row }) => row.original.assignedAgentName ?? "—" },
    { header: "Updated", cell: ({ row }) => <div><div>{fmtDateTime(row.original.updatedAt)}</div><div className="text-xs text-slate-500">by {row.original.updatedByName}</div></div> },
    { header: "Remarks", cell: ({ row }) => <span className="line-clamp-2 max-w-48 text-slate-600">{row.original.remarks || "—"}</span> },
    { header: "", id: "a", cell: ({ row }) => (
      <div className="flex gap-1">
        {canEdit && !row.original.rejected && <Button size="sm" variant="secondary" onClick={() => { setEdit(row.original); setSel(row.original.status); setRem(""); }}>Update</Button>}
        <Button size="sm" variant="ghost" aria-label="History" onClick={() => setHist(row.original)}><History className="h-4 w-4" /></Button>
      </div>
    ) },
  ], [canEdit]);

  return (
    <Card>
      <div className="grid gap-3 border-b border-slate-100 p-3 sm:grid-cols-3 sm:p-4">
        <Input aria-label="Search" placeholder="Search customer or inquiry ID" value={q} onChange={(e) => setQ(e.target.value)} />
        <Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option>{INQUIRY_STATUSES.map((s) => <option key={s}>{s}</option>)}<option value="Rejected">Rejected</option></Select>
        {isAdmin && <Select aria-label="Agent" value={agentId} onChange={(e) => setAgentId(e.target.value)}><option value="">All agents</option>{agents.data?.items.map((a) => <option key={a.uid} value={a.uid}>{a.name}</option>)}</Select>}
      </div>
      {error && <p role="alert" className="px-4 py-3 text-sm text-red-600">{error}</p>}
      <DataTable data={data?.items ?? []} columns={columns} loading={loading} emptyTitle="No applications found" card={(r) => (
        <div>
          <div className="flex items-start justify-between gap-2"><Link href={`/inquiries/${r.id}`} className="font-medium text-indigo-700">{r.inquiryNo}</Link><InquiryStatusBadge status={r.status} rejected={r.rejected} reason={r.rejectionReason} showReason /></div>
          <p className="text-sm text-slate-900">{r.customerName}</p>
          <p className="text-xs text-slate-500">{r.assignedAgentName ?? "Unassigned"} · {fmtDateTime(r.updatedAt)} · {r.updatedByName}</p>
          <div className="mt-2 flex gap-2">{canEdit && !r.rejected && <Button size="sm" variant="secondary" onClick={() => { setEdit(r); setSel(r.status); setRem(""); }}>Update</Button>}<Button size="sm" variant="ghost" onClick={() => setHist(r)}>History</Button></div>
        </div>
      )} />
      <ListNotice meta={data?.meta} onMore={pg.more} noun="applications" />
      <Modal open={!!edit} onOpenChange={(o) => !o && setEdit(null)} title="Update status" description={edit ? `${edit.inquiryNo} · ${edit.customerName}` : ""}>
        <div className="space-y-4">
          <Field label="Status"><Select value={sel} onChange={(e) => setSel(e.target.value)}>{options.map((s) => <option key={s}>{s}</option>)}</Select></Field>
          <Field label="Remarks"><Textarea rows={3} value={rem} onChange={(e) => setRem(e.target.value)} /></Field>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={() => setEdit(null)}>Cancel</Button>
            <Button disabled={!edit || sel === edit.status} onClick={async () => { const ok = await act(() => api(`/api/inquiries/${edit!.id}/status`, { method: "POST", json: { status: sel, remarks: rem } }), "Status updated"); if (ok) { setEdit(null); reload(); } }}>Save</Button>
          </div>
        </div>
      </Modal>
      <Modal open={!!hist} onOpenChange={(o) => !o && setHist(null)} title="Status history" description={hist?.inquiryNo}>
        <ol className="space-y-3">
          {history.data?.history.map((h) => (
            <li key={h.id} className="border-l-2 border-indigo-200 pl-3">
              <p className="text-sm text-slate-900">{h.from ? `${h.from} → ` : ""}<strong>{h.to}</strong></p>
              {h.remarks && <p className="text-sm text-slate-600">{h.remarks}</p>}
              <p className="text-xs text-slate-400">{h.byName} · {fmtDateTime(h.at)}</p>
            </li>
          )) ?? <p className="text-sm text-slate-500">Loading…</p>}
        </ol>
      </Modal>
    </Card>
  );
}
