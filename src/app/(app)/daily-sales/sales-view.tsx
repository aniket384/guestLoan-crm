"use client";
import { ListNotice, useLimit, type PageMeta } from "@/components/crm/list-notice";
import { useState } from "react";
import Link from "next/link";
import { CheckCircle2, FileText, Users } from "lucide-react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Select } from "@/components/ui/input";
import { StatusBadge } from "@/components/ui/badge";
import { StatCard } from "@/components/crm/stat-card";
import { DateFilter } from "@/components/crm/date-filter";
import { SalesChart } from "@/components/crm/charts";
import { useFetch } from "@/components/crm/use-fetch";
import { Empty, Skeleton } from "@/components/ui/states";
import { fmtDate } from "@/lib/dates";
import { INQUIRY_STATUSES } from "@/lib/constants";

type Data = {
  from: string; to: string; today: string; total: number; completed: number; byStatus: Record<string, number>;
  byAgent: { agent: string; count: number; completed: number }[]; byDay: { date: string; count: number }[];
  items: { id: string; inquiryNo: string; customerName: string; status: string; assignedAgentName: string | null; createdDate: string }[]; meta: PageMeta;
};

export function SalesView({ isAdmin, canExport }: { isAdmin: boolean; canExport: boolean }) {
  const [range, setRange] = useState<{ from: string; to: string }>({ from: "", to: "" });
  const [agentId, setAgentId] = useState("");
  const pg = useLimit();
  const qs = new URLSearchParams({ ...(range.from && { from: range.from }), ...(range.to && { to: range.to }), ...(agentId && { agentId }) }).toString();
  const { data, loading, error } = useFetch<Data>(`/api/daily-sales?${qs}&limit=${pg.limit}`);
  const agents = useFetch<{ items: { uid: string; name: string }[] }>(isAdmin ? "/api/directory" : null);
  const d = data;
  return (
    <div className="space-y-4">
      <Card><CardBody>
        <DateFilter from={range.from || d?.from || ""} to={range.to || d?.to || ""} onChange={(f, t) => setRange({ from: f, to: t })} exportHref={canExport ? `/api/daily-sales/export?${qs}` : undefined}>
          {isAdmin && <label className="text-xs font-medium text-slate-500">Agent<Select value={agentId} onChange={(e) => setAgentId(e.target.value)} className="mt-1 w-44"><option value="">All agents</option>{agents.data?.items.map((a) => <option key={a.uid} value={a.uid}>{a.name}</option>)}</Select></label>}
        </DateFilter>
        {d && <p className="mt-2 text-xs text-slate-500">Showing {fmtDate(d.from)} – {fmtDate(d.to)}{d.from === d.today && d.to === d.today ? " (today)" : ""}</p>}
      </CardBody></Card>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {!d ? <Skeleton className="h-40 w-full" /> : (
        <>
          <ListNotice meta={{ ...d.meta, hasMore: false }} noun="inquiries" />
          <div className="grid gap-3 min-[420px]:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Inquiries created" value={d.total} icon={FileText} />
            <StatCard label="Completed" value={d.completed} icon={CheckCircle2} tone="green" />
            <StatCard label="Active agents" value={d.byAgent.length} icon={Users} tone="blue" />
            <StatCard label="Approved" value={d.byStatus["Approved"] ?? 0} icon={CheckCircle2} />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="min-w-0"><CardHeader title="Status-wise inquiries" /><CardBody className="grid gap-2 min-[420px]:grid-cols-2">{INQUIRY_STATUSES.map((s) => <div key={s} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2"><StatusBadge status={s} /><span className="text-sm font-semibold">{d.byStatus[s] ?? 0}</span></div>)}</CardBody></Card>
            <Card className="min-w-0"><CardHeader title="Agent-wise inquiries" />
              {d.byAgent.length ? <ul className="divide-y divide-slate-100">{d.byAgent.map((a) => <li key={a.agent} className="flex items-center justify-between px-5 py-2.5 text-sm"><span>{a.agent}</span><span><b>{a.count}</b> <span className="text-xs text-slate-500">({a.completed} completed)</span></span></li>)}</ul> : <Empty title="No inquiries in this range" />}
            </Card>
          </div>
          {d.byDay.length > 1 && <Card className="min-w-0"><CardHeader title="Inquiries per day" /><CardBody><SalesChart data={d.byDay} /></CardBody></Card>}
          <Card>
            <CardHeader title="Inquiries" description={`${d.meta.matched.toLocaleString()} record(s)`} />
            {d.items.length ? <ul className="divide-y divide-slate-100">{d.items.map((i) => (
              <li key={i.id}><Link href={`/inquiries/${i.id}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-slate-50 sm:px-5">
                <span className="min-w-0"><span className="block truncate text-sm font-medium">{i.customerName}</span><span className="text-xs text-slate-500">{i.inquiryNo} · {i.assignedAgentName ?? "Unassigned"} · {fmtDate(i.createdDate)}</span></span>
                <StatusBadge status={i.status} />
              </Link></li>))}</ul> : <Empty title="No inquiries in this range" />}
            <ListNotice meta={{ ...d.meta, incomplete: false }} onMore={pg.more} noun="inquiries" />
          </Card>
        </>
      )}
      {loading && !d && null}
    </div>
  );
}
