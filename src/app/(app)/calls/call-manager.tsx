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
import { LogCallDialog } from "@/components/crm/log-call-dialog";
import { FollowUpBadge } from "@/components/crm/call-history-list";
import { fmtDate, fmtDateTime } from "@/lib/dates";
import { cn } from "@/lib/utils";
import type { CallView } from "@/lib/services/calls";

const TABS = [["due", "Follow-ups due"], ["all", "All calls"], ["mine", "My history"]] as const;
type Tab = (typeof TABS)[number][0];

export function CallManager({ isAdmin, canManage }: { isAdmin: boolean; canManage: boolean }) {
  const [tab, setTab] = useState<Tab>("due");
  const [range, setRange] = useState({ from: "", to: "" });
  const [status, setStatus] = useState("");
  const [agentId, setAgentId] = useState("");
  const [log, setLog] = useState(false);
  const [done, setDone] = useState<CallView | null>(null);
  const pg = useLimit();
  const qs = new URLSearchParams({
    ...(tab === "due" && { followUp: "due_or_overdue" }), ...(tab === "mine" && { mine: "1" }),
    ...(tab !== "due" && range.from && { from: range.from }), ...(tab !== "due" && range.to && { to: range.to }),
    ...(status && { status }), ...(isAdmin && agentId && { agentId }),
  }).toString();
  const { data, loading, error, reload } = useFetch<{ items: CallView[]; meta: PageMeta; today: string }>(`/api/calls?${qs}&limit=${pg.limit}`);
  const settings = useFetch<{ callStatuses: string[] }>("/api/settings");
  const agents = useFetch<{ items: { uid: string; name: string }[] }>(isAdmin ? "/api/directory" : null);

  const cols: ColumnDef<CallView, unknown>[] = [
    { header: "Customer", cell: (c) => <Link href={`/inquiries/${c.row.original.inquiryId}`} className="font-medium text-indigo-700 hover:underline">{c.row.original.customerName}</Link> },
    { header: "Loan / inquiry no.", accessorKey: "loanNo" },
    { header: "Agent", cell: (c) => c.row.original.assignedAgentName ?? "—" },
    { header: "Call time", cell: (c) => fmtDateTime(c.row.original.callAt) },
    { header: "Call status", accessorKey: "callStatus" },
    { header: "Feedback", cell: (c) => c.row.original.feedback || "—" },
    { header: "Follow-up", cell: (c) => c.row.original.followUpDate ? <FollowUpBadge c={c.row.original} /> : "—" },
    { header: "", id: "act", cell: (c) => canManage && c.row.original.followUpOpen ? <Button size="sm" variant="success" onClick={() => setDone(c.row.original)}>Complete</Button> : null },
  ];

  return (
    <div className="space-y-4">
      <div role="tablist" className="flex gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
        {TABS.map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => { setTab(k); pg.reset(); }} className={cn("flex-1 whitespace-nowrap rounded-lg px-4 py-2 text-sm font-medium transition-colors", tab === k ? "bg-indigo-700 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100")}>{l}</button>
        ))}
      </div>
      <Card><CardBody>
        <DateFilter from={range.from} to={range.to} onChange={(f, t) => { setRange({ from: f, to: t }); pg.reset(); }}>
          <label className="text-xs font-medium text-slate-500">Call status<Select value={status} onChange={(e) => { setStatus(e.target.value); pg.reset(); }} className="mt-1 w-44"><option value="">All</option>{settings.data?.callStatuses.map((s) => <option key={s}>{s}</option>)}</Select></label>
          {isAdmin && <label className="text-xs font-medium text-slate-500">Agent<Select value={agentId} onChange={(e) => { setAgentId(e.target.value); pg.reset(); }} className="mt-1 w-44"><option value="">All agents</option>{agents.data?.items.map((a) => <option key={a.uid} value={a.uid}>{a.name}</option>)}</Select></label>}
        </DateFilter>
        {tab === "due" && <p className="mt-2 text-xs text-slate-500">Open follow-ups due today or overdue{data ? ` (as of ${fmtDate(data.today)})` : ""}. A follow-up closes when a newer call is logged for the same customer.</p>}
      </CardBody></Card>
      <Card>
        <CardHeader title={TABS.find((t) => t[0] === tab)![1]} description={data ? `${data.meta.matched.toLocaleString()} call(s)` : undefined}
          action={canManage ? <Button size="sm" onClick={() => setLog(true)}><Plus className="h-3.5 w-3.5" /> Log call</Button> : undefined} />
        {error ? <p role="alert" className="px-5 py-6 text-sm text-red-600">{error}</p> : (
          <>
            <DataTable
              data={data?.items ?? []} columns={cols} loading={loading}
              emptyTitle={tab === "due" ? "No follow-ups due" : "No calls found"} emptyHint={canManage ? "Log a call to get started." : undefined}
              card={(c) => (
                <div>
                  <span className="flex items-center justify-between gap-2"><Link href={`/inquiries/${c.inquiryId}`} className="truncate text-sm font-medium text-indigo-700">{c.customerName}</Link><FollowUpBadge c={c} /></span>
                  <span className="mt-0.5 block text-xs text-slate-500">{c.callStatus}{c.feedback ? ` · ${c.feedback}` : ""} · {fmtDateTime(c.callAt)} · {c.assignedAgentName ?? "—"}</span>
                  {canManage && c.followUpOpen && <Button size="sm" variant="success" className="mt-2" onClick={() => setDone(c)}>Complete follow-up</Button>}
                </div>
              )}
            />
            <ListNotice meta={data?.meta} onMore={pg.more} noun="calls" />
          </>
        )}
      </Card>
      <LogCallDialog open={log} onClose={() => setLog(false)} onDone={reload} />
      <LogCallDialog open={!!done} completeFollowUpOf={done ? { id: done.id, customerName: done.customerName } : null} onClose={() => setDone(null)} onDone={reload} />
    </div>
  );
}
