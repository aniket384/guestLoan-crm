"use client";
import { loanLabel, LOAN_LABEL_TONE } from "@/lib/loan-label";
import { useMemo, useState } from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { Card, CardHeader } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { DataTable } from "@/components/crm/data-table";
import { ListNotice, useLimit, type PageMeta } from "@/components/crm/list-notice";
import { useDebounced, useFetch } from "@/components/crm/use-fetch";
import { formatMinor } from "@/lib/money";
import { fmtDate } from "@/lib/dates";
import type { ExtensionDoc, LoanDoc } from "@/lib/types";
import { EXT_TONE } from "./ext-tone";

export function LoanList({ canApprove }: { canApprove: boolean }) {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const dq = useDebounced(q);
  const pg = useLimit();
  const url = useMemo(() => { const p = new URLSearchParams(); p.set("limit", String(pg.limit)); if (dq) p.set("q", dq); if (status) p.set("status", status); return `/api/loans?${p}`; }, [dq, status, pg.limit]);
  const { data, loading, error } = useFetch<{ items: LoanDoc[]; meta: PageMeta }>(url);
  const pending = useFetch<{ items: ExtensionDoc[] }>("/api/extensions");

  const columns = useMemo<ColumnDef<LoanDoc, unknown>[]>(() => [
    { header: "Loan", cell: ({ row }) => <Link className="font-medium text-indigo-700 hover:underline" href={`/loans/${row.original.id}`}>{row.original.loanNo}</Link> },
    { header: "Customer", cell: ({ row }) => row.original.customerName },
    { header: "Amount", cell: ({ row }) => formatMinor(row.original.loanAmountMinor) },
    { header: "EMI", cell: ({ row }) => formatMinor(row.original.emiAmountMinor) },
    { header: "Tenure", cell: ({ row }) => `${row.original.tenureMonths} mo` },
    { header: "Rate", cell: ({ row }) => `${row.original.annualRatePct}% flat` },
    { header: "Disbursed", cell: ({ row }) => fmtDate(row.original.disbursementDate) },
    { header: "Agent", cell: ({ row }) => row.original.assignedAgentName ?? "—" },
    { header: "Status", cell: ({ row }) => <Badge tone={LOAN_LABEL_TONE[loanLabel(row.original)]}>{loanLabel(row.original)}</Badge> },
  ], []);

  return (
    <div className="space-y-4">
      {pending.data && pending.data.items.length > 0 && (
        <Card>
          <CardHeader title="Open extension requests" description={canApprove ? "Awaiting review, approval or implementation" : "Requests on your loans"} />
          <ul className="divide-y divide-slate-100">
            {pending.data.items.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm sm:px-5">
                <span><Link className="font-medium text-indigo-700 hover:underline" href={`/loans/${e.loanId}`}>{e.loanNo}</Link> · {e.customerName} · +{e.approvedExtraMonths ?? e.requestedExtraMonths} months</span>
                <Badge tone={EXT_TONE[e.status]}>{e.status.replace("_", " ")}</Badge>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Card>
        <div className="grid gap-3 border-b border-slate-100 p-3 sm:grid-cols-3 sm:p-4">
          <Input aria-label="Search" placeholder="Search loan number or customer" value={q} onChange={(e) => setQ(e.target.value)} />
          <Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option><option value="FRESH">Fresh</option><option value="RELOAN">Reloan</option><option value="EXTEND">Extend</option><option value="CLOSED">Close</option></Select>
        </div>
        {error && <p role="alert" className="px-4 py-3 text-sm text-red-600">{error}</p>}
        <DataTable data={data?.items ?? []} columns={columns} loading={loading} emptyTitle="No loans yet" card={(l) => (
          <div>
            <div className="flex items-start justify-between gap-2"><Link href={`/loans/${l.id}`} className="font-medium text-indigo-700">{l.loanNo}</Link><Badge tone={LOAN_LABEL_TONE[loanLabel(l)]}>{loanLabel(l)}</Badge></div>
            <p className="text-sm text-slate-900">{l.customerName}</p>
            <p className="text-xs text-slate-500">{formatMinor(l.loanAmountMinor)} · EMI {formatMinor(l.emiAmountMinor)} × {l.tenureMonths} · {l.assignedAgentName ?? "Unassigned"}</p>
          </div>
        )} />
        <ListNotice meta={data?.meta} onMore={pg.more} noun="loans" />
      </Card>
    </div>
  );
}
