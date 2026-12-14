"use client";
import { ListNotice, useLimit, type PageMeta } from "@/components/crm/list-notice";
import { useState } from "react";
import { AlertTriangle, Hash, Hourglass, Wallet } from "lucide-react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Select } from "@/components/ui/input";
import { StatCard } from "@/components/crm/stat-card";
import { DateFilter } from "@/components/crm/date-filter";
import { CollectionsChart } from "@/components/crm/charts";
import { useFetch } from "@/components/crm/use-fetch";
import { Empty, Skeleton } from "@/components/ui/states";
import { T, TableWrap, Td, Th, Tr } from "@/components/ui/table";
import { formatMinor } from "@/lib/money";
import { fmtDate } from "@/lib/dates";
import type { CollectionDoc } from "@/lib/types";

type Data = {
  from: string; to: string; today: string; totalMinor: number; count: number; pending: number; overdue: number; pendingVerificationCount: number; pendingVerificationMinor: number;
  byAgent: { agent: string; count: number; amountMinor: number }[]; byDay: { date: string; amountMinor: number }[]; transactions: CollectionDoc[]; meta: PageMeta;
};

export function CollectionsView({ isAdmin, canExport }: { isAdmin: boolean; canExport: boolean }) {
  const [range, setRange] = useState({ from: "", to: "" });
  const [agentId, setAgentId] = useState("");
  const qs = new URLSearchParams({ ...(range.from && { from: range.from }), ...(range.to && { to: range.to }), ...(agentId && { agentId }) }).toString();
  const pg = useLimit();
  const { data: d, error } = useFetch<Data>(`/api/daily-collections?${qs}&limit=${pg.limit}`);
  const agents = useFetch<{ items: { uid: string; name: string }[] }>(isAdmin ? "/api/directory" : null);
  return (
    <div className="space-y-4">
      <Card><CardBody>
        <DateFilter from={range.from || d?.from || ""} to={range.to || d?.to || ""} onChange={(f, t) => setRange({ from: f, to: t })} exportHref={canExport ? `/api/daily-collections/export?${qs}` : undefined}>
          {isAdmin && <label className="text-xs font-medium text-slate-500">Agent<Select value={agentId} onChange={(e) => setAgentId(e.target.value)} className="mt-1 w-44"><option value="">All agents</option>{agents.data?.items.map((a) => <option key={a.uid} value={a.uid}>{a.name}</option>)}</Select></label>}
        </DateFilter>
      </CardBody></Card>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {!d ? <Skeleton className="h-40 w-full" /> : (
        <>
          <ListNotice meta={{ ...d.meta, hasMore: false }} noun="payments" />
          <div className="grid gap-3 min-[420px]:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Amount collected" value={formatMinor(d.totalMinor)} icon={Wallet} tone="green" sub={`${fmtDate(d.from)} – ${fmtDate(d.to)}`} />
            <StatCard label="Collections" value={d.count} icon={Hash} />
            <StatCard label="Pending collections" value={d.pending} icon={Hourglass} tone="orange" href="/collections?status=open" />
            <StatCard label="Overdue collections" value={d.overdue} icon={AlertTriangle} tone="red" href="/collections?status=overdue" />
          </div>
          {d.pendingVerificationCount > 0 && (
            <p data-testid="pending-verification-note" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
              {d.pendingVerificationCount} payment(s) worth <b>{formatMinor(d.pendingVerificationMinor)}</b> are awaiting verification and are <b>not</b> included in the collected total.{" "}
              <a className="font-medium underline" href="/collections?tab=payments">Review</a>
            </p>
          )}
          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="min-w-0"><CardHeader title="Agent-wise collections" />
              {d.byAgent.length ? <ul className="divide-y divide-slate-100">{d.byAgent.map((a) => <li key={a.agent} className="flex items-center justify-between px-5 py-2.5 text-sm"><span>{a.agent}</span><span><b>{formatMinor(a.amountMinor)}</b> <span className="text-xs text-slate-500">({a.count})</span></span></li>)}</ul> : <Empty title="No collections in this range" />}
            </Card>
            <Card className="min-w-0"><CardHeader title="Collections per day" /><CardBody><CollectionsChart data={d.byDay} /></CardBody></Card>
          </div>
          <Card>
            <CardHeader title="Payment transactions" description={`${d.meta.matched.toLocaleString()} record(s)`} />
            {d.transactions.length ? (
              <TableWrap><T className="min-w-[860px]">
                <thead><tr><Th>Date</Th><Th>Customer</Th><Th>Amount</Th><Th>Transaction ID</Th><Th>Platform</Th><Th>Mode</Th><Th>Entered by</Th><Th>Remarks</Th></tr></thead>
                <tbody>{d.transactions.map((c) => (
                  <Tr key={c.id}><Td>{fmtDate(c.collectedDate)}</Td><Td className="font-medium text-slate-900">{c.customerName}</Td><Td className="font-semibold text-emerald-700">{formatMinor(c.amountMinor)}</Td><Td className="font-mono text-xs">{c.transactionId || "—"}</Td><Td>{c.platform}</Td><Td>{c.paymentMode}</Td><Td>{c.enteredByName}</Td><Td className="max-w-48 truncate">{c.remarks || "—"}</Td></Tr>
                ))}</tbody>
              </T></TableWrap>
            ) : <Empty title="No payments recorded in this range" />}
            <ListNotice meta={{ ...d.meta, incomplete: false }} onMore={pg.more} noun="payments" />
          </Card>
        </>
      )}
    </div>
  );
}
