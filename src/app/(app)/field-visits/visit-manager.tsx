"use client";
import { useState } from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { Plus } from "lucide-react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { DataTable } from "@/components/crm/data-table";
import { DateFilter } from "@/components/crm/date-filter";
import { ListNotice, useLimit, type PageMeta } from "@/components/crm/list-notice";
import { useFetch } from "@/components/crm/use-fetch";
import { AssignVisitDialog, RecordVisitDialog, VisitDetailDialog, VisitStatusBadge, visitStatusLabel } from "@/components/crm/visit-dialogs";
import { fmtDateTime } from "@/lib/dates";
import { VISIT_STATUSES } from "@/lib/constants";
import type { VisitView } from "@/lib/services/visits";

type Perms = { assign: boolean; record: boolean };

export function VisitManager({ isAdmin, perms }: { isAdmin: boolean; perms: Perms }) {
  const [range, setRange] = useState({ from: "", to: "" });
  const [status, setStatus] = useState("");
  const [agentId, setAgentId] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [assign, setAssign] = useState(false);
  const [rec, setRec] = useState<VisitView | null>(null);
  const pg = useLimit();
  const qs = new URLSearchParams({ ...(range.from && { from: range.from }), ...(range.to && { to: range.to }), ...(status && { status }), ...(agentId && { agentId }) }).toString();
  const { data, loading, error, reload } = useFetch<{ items: VisitView[]; meta: PageMeta }>(`/api/visits?${qs}&limit=${pg.limit}`);
  const agents = useFetch<{ items: { uid: string; name: string }[] }>(isAdmin ? "/api/directory" : null);

  const cols: ColumnDef<VisitView, unknown>[] = [
    { header: "Field agent", accessorKey: "assignedAgentName", cell: (c) => c.row.original.assignedAgentName ?? "—" },
    { header: "Customer", cell: (c) => <Link href={`/inquiries/${c.row.original.inquiryId}`} onClick={(e) => e.stopPropagation()} className="font-medium text-indigo-700 hover:underline">{c.row.original.customerName}</Link> },
    { header: "Loan / inquiry no.", accessorKey: "loanNo" },
    { header: "Date / time", cell: (c) => fmtDateTime(c.row.original.visitAt ?? c.row.original.scheduledFor ?? c.row.original.createdAt) },
    { header: "Status", cell: (c) => <VisitStatusBadge status={c.row.original.status} /> },
    { header: "Type", cell: (c) => c.row.original.visitType ?? "—" },
    { header: "Photos", cell: (c) => c.row.original.photoCount },
    { header: "", id: "act", cell: (c) => perms.record && (c.row.original.status === "ASSIGNED" || c.row.original.status === "NOT_AVAILABLE")
      ? <Button size="sm" onClick={(e) => { e.stopPropagation(); setRec(c.row.original); }}>Record visit</Button> : null },
  ];

  return (
    <div className="space-y-4">
      <Card><CardBody>
        <DateFilter from={range.from} to={range.to} onChange={(f, t) => { setRange({ from: f, to: t }); pg.reset(); }}>
          <label className="text-xs font-medium text-slate-500">Status<Select value={status} onChange={(e) => { setStatus(e.target.value); pg.reset(); }} className="mt-1 w-44"><option value="">All statuses</option>{VISIT_STATUSES.map((s) => <option key={s} value={s}>{visitStatusLabel[s]}</option>)}</Select></label>
          {isAdmin && <label className="text-xs font-medium text-slate-500">Agent<Select value={agentId} onChange={(e) => { setAgentId(e.target.value); pg.reset(); }} className="mt-1 w-44"><option value="">All agents</option>{agents.data?.items.map((a) => <option key={a.uid} value={a.uid}>{a.name}</option>)}</Select></label>}
        </DateFilter>
      </CardBody></Card>
      <Card>
        <CardHeader title="Visits" description={data ? `${data.meta.matched.toLocaleString()} visit(s)` : undefined}
          action={perms.assign ? <Button size="sm" onClick={() => setAssign(true)}><Plus className="h-3.5 w-3.5" /> Assign visit</Button> : undefined} />
        {error ? <p role="alert" className="px-5 py-6 text-sm text-red-600">{error}</p> : (
          <>
            <DataTable
              data={data?.items ?? []} columns={cols} loading={loading} onRowClick={(v) => setOpen(v.id)}
              emptyTitle="No field visits" emptyHint={perms.assign ? "Assign a visit to get started." : "Visits assigned to you will appear here."}
              card={(v) => (
                <button type="button" onClick={() => setOpen(v.id)} className="block w-full text-left">
                  <span className="flex items-center justify-between gap-2"><span className="truncate text-sm font-medium">{v.customerName}</span><VisitStatusBadge status={v.status} /></span>
                  <span className="mt-0.5 block text-xs text-slate-500">{v.assignedAgentName ?? "—"} · {v.loanNo} · {fmtDateTime(v.visitAt ?? v.scheduledFor ?? v.createdAt)}{v.visitType ? ` · ${v.visitType}` : ""}</span>
                </button>
              )}
            />
            <ListNotice meta={data?.meta} onMore={pg.more} noun="visits" />
          </>
        )}
      </Card>
      <VisitDetailDialog visitId={open} onClose={() => setOpen(null)} canRecord={perms.record} canAssign={perms.assign} onChanged={reload} />
      <RecordVisitDialog visit={rec} onClose={() => setRec(null)} onDone={reload} />
      <AssignVisitDialog open={assign} onClose={() => setAssign(false)} onDone={reload} canListAgents={isAdmin} />
    </div>
  );
}
