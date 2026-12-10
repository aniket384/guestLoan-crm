"use client";
import { ListNotice, useLimit, type PageMeta } from "@/components/crm/list-notice";
import { useState } from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { Card } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { DataTable } from "@/components/crm/data-table";
import { useFetch } from "@/components/crm/use-fetch";
import { fmtDateTime } from "@/lib/dates";
import { cn } from "@/lib/utils";

type Item = { id: string; inquiryId: string; inquiryNo: string; customerName: string; agent: string | null; label: string; status: string; updatedAt: string };
const TABS = [["pending", "Pending verification"], ["rejected", "Rejected / re-upload"], ["all", "All records"]] as const;

const columns: ColumnDef<Item, unknown>[] = [
  { header: "Customer", cell: ({ row }) => <div><div className="font-medium text-slate-900">{row.original.customerName}</div><Link className="text-xs text-indigo-700 hover:underline" href={`/inquiries/${row.original.inquiryId}`}>{row.original.inquiryNo}</Link></div> },
  { header: "Document", cell: ({ row }) => row.original.label },
  { header: "Status", cell: ({ row }) => <StatusBadge status={row.original.status} /> },
  { header: "Agent", cell: ({ row }) => row.original.agent ?? "—" },
  { header: "Updated", cell: ({ row }) => fmtDateTime(row.original.updatedAt) },
  { header: "", id: "a", cell: ({ row }) => <Link className="text-sm font-medium text-indigo-700 hover:underline" href={`/inquiries/${row.original.inquiryId}#doc-${row.original.id}`}>Review</Link> },
];

export function DocumentQueue() {
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("pending");
  const pg = useLimit();
  const { data, loading, error } = useFetch<{ items: Item[]; meta: PageMeta }>(`/api/documents/queue?filter=${tab}&limit=${pg.limit}`);
  return (
    <Card>
      <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-slate-100 px-3 pt-2">
        {TABS.map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={cn("whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium", tab === k ? "border-indigo-700 text-indigo-800" : "border-transparent text-slate-500 hover:text-slate-800")}>{l}</button>
        ))}
      </div>
      {error && <p role="alert" className="px-4 py-3 text-sm text-red-600">{error}</p>}
      <DataTable data={data?.items ?? []} columns={columns} loading={loading} emptyTitle={tab === "pending" ? "No documents waiting for verification" : "No records"} card={(r) => (
        <Link href={`/inquiries/${r.inquiryId}`} className="block">
          <div className="flex items-start justify-between gap-2"><span className="font-medium text-slate-900">{r.label}</span><StatusBadge status={r.status} /></div>
          <div className="mt-1 text-xs text-slate-500">{r.customerName} · {r.inquiryNo}</div>
        </Link>
      )} />
      <ListNotice meta={data?.meta} onMore={pg.more} noun="documents" />
    </Card>
  );
}
