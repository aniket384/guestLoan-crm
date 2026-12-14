"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { Search } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { InquiryStatusBadge } from "@/components/crm/inquiry-status-badge";
import { CaseBadge } from "@/components/crm/sections/case-badge";
import { DataTable } from "@/components/crm/data-table";
import { useDebounced, useFetch } from "@/components/crm/use-fetch";
import { CASE_STATUSES, INQUIRY_STATUSES } from "@/lib/constants";
import { formatMinor } from "@/lib/money";
import { fmtDate } from "@/lib/dates";
import { api } from "@/lib/api-client";
import type { InquiryDoc } from "@/lib/types";

type Page = { items: InquiryDoc[]; nextCursor: string | null; incomplete?: boolean };

export function InquiryList({ initialQ, initialStatus, isAdmin, canArchive }: { initialQ: string; initialStatus: string; isAdmin: boolean; canArchive: boolean }) {
  const router = useRouter();
  const [q, setQ] = useState(initialQ);
  const [status, setStatus] = useState(initialStatus);
  const [agentId, setAgentId] = useState("");
  const [caseStatus, setCaseStatus] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [archived, setArchived] = useState(false);
  const dq = useDebounced(q);
  const [extra, setExtra] = useState<InquiryDoc[]>([]);
  const [loadingMore, setLoadingMore] = useState(false);

  const url = useMemo(() => {
    const p = new URLSearchParams();
    if (dq) p.set("q", dq);
    if (status === "Rejected") p.set("rejected", "true"); // "Rejected" is a visible status backed by the rejected flag
    else if (status) p.set("status", status);
    if (agentId) p.set("agentId", agentId);
    if (caseStatus) p.set("caseStatus", caseStatus);
    if (from) p.set("from", from);
    if (to) p.set("to", to);
    if (archived) p.set("archived", "true");
    return `/api/inquiries?${p}`;
  }, [dq, status, agentId, caseStatus, from, to, archived]);
  const { data, loading, error } = useFetch<Page>(url);
  const agents = useFetch<{ items: { uid: string; name: string }[] }>(isAdmin ? "/api/directory" : null);
  const [cursorState, setCursorState] = useState<{ url: string; cursor: string | null }>({ url: "", cursor: null });
  const cursor = cursorState.url === url ? cursorState.cursor : (data?.nextCursor ?? null);
  const rows = cursorState.url === url ? [...(data?.items ?? []), ...extra] : (data?.items ?? []);

  async function more() {
    const c = cursor ?? data?.nextCursor;
    if (!c) return;
    setLoadingMore(true);
    try {
      const r = await api<Page>(`${url}&cursor=${encodeURIComponent(c)}`);
      setExtra((e) => (cursorState.url === url ? [...e, ...r.items] : r.items));
      setCursorState({ url, cursor: r.nextCursor });
    } finally { setLoadingMore(false); }
  }

  const columns = useMemo<ColumnDef<InquiryDoc, unknown>[]>(() => [
    { header: "Inquiry", cell: ({ row }) => <Link href={`/inquiries/${row.original.id}`} className="font-medium text-indigo-700 hover:underline">{row.original.inquiryNo}</Link> },
    { header: "Customer", cell: ({ row }) => <div><div className="font-medium text-slate-900">{row.original.customerName}</div><div className="text-xs text-slate-500">{row.original.customerPhone}</div></div> },
    { header: "Status", cell: ({ row }) => <InquiryStatusBadge status={row.original.status} rejected={row.original.rejected} reason={row.original.rejection?.reason} showReason /> },
    { header: "Case", cell: ({ row }) => <CaseBadge status={row.original.caseStatus} /> },
    { header: "Loan req. / salary", cell: ({ row }) => <div className="text-xs text-slate-700"><div>{row.original.loanRequirementMinor ? formatMinor(row.original.loanRequirementMinor) : "—"}</div><div className="text-slate-500">{row.original.monthlySalaryMinor ? `${formatMinor(row.original.monthlySalaryMinor)}/mo` : "—"}</div></div> },
    { header: "Agent", cell: ({ row }) => row.original.assignedAgentName ?? <span className="text-slate-400">Unassigned</span> },
    { header: "Created", cell: ({ row }) => fmtDate(row.original.createdDate) },
    { header: "Updated", cell: ({ row }) => fmtDate(row.original.updatedAt.slice(0, 10)) },
  ], []);

  const reset = () => { setExtra([]); setCursorState({ url: "", cursor: null }); };
  void canArchive;

  return (
    <Card>
      <div className="grid gap-3 border-b border-slate-100 p-3 sm:grid-cols-2 sm:p-4 lg:grid-cols-4 xl:grid-cols-8">
        <div className="relative sm:col-span-2 lg:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input aria-label="Search" placeholder="Name, phone, email or inquiry ID" className="pl-9" value={q} onChange={(e) => { setQ(e.target.value); reset(); }} />
        </div>
        <Select aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value); reset(); }}>
          <option value="">All statuses</option>
          {INQUIRY_STATUSES.map((s) => <option key={s}>{s}</option>)}
          <option value="Rejected">Rejected</option>
        </Select>
        <Select aria-label="Case status" value={caseStatus} onChange={(e) => { setCaseStatus(e.target.value); reset(); }}>
          <option value="">All case statuses</option>
          {CASE_STATUSES.map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}
        </Select>
        {isAdmin && (
          <Select aria-label="Agent" value={agentId} onChange={(e) => { setAgentId(e.target.value); reset(); }}>
            <option value="">All agents</option>
            {agents.data?.items.map((a) => <option key={a.uid} value={a.uid}>{a.name}</option>)}
          </Select>
        )}
        <Input aria-label="From date" type="date" value={from} onChange={(e) => { setFrom(e.target.value); reset(); }} />
        <Input aria-label="To date" type="date" value={to} onChange={(e) => { setTo(e.target.value); reset(); }} />
        {isAdmin && (
          <label className="flex items-center gap-2 text-sm text-slate-600 sm:col-span-2 lg:col-span-4 xl:col-span-8">
            <input type="checkbox" checked={archived} onChange={(e) => { setArchived(e.target.checked); reset(); }} className="h-4 w-4 rounded border-slate-300 accent-indigo-700" /> Show archived inquiries
          </label>
        )}
      </div>
      {error && <p role="alert" className="px-4 py-3 text-sm text-red-600">{error}</p>}
      <DataTable
        data={rows} columns={columns} loading={loading} emptyTitle="No inquiries match your filters" emptyHint="Try clearing the search or filters."
        onRowClick={(r) => router.push(`/inquiries/${r.id}`)}
        card={(r) => (
          <Link href={`/inquiries/${r.id}`} className="block">
            <div className="flex items-start justify-between gap-2"><span className="min-w-0 truncate font-medium text-slate-900">{r.customerName}</span><span className="flex shrink-0 gap-1"><InquiryStatusBadge status={r.status} rejected={r.rejected} reason={r.rejection?.reason} showReason /></span></div>
            <div className="mt-1 flex items-center gap-2 text-xs text-slate-500"><CaseBadge status={r.caseStatus} />{r.loanRequirementMinor ? <span>Loan {formatMinor(r.loanRequirementMinor)}</span> : null}</div>
            <div className="mt-1 text-xs text-slate-500">{r.inquiryNo} · {r.customerPhone}</div>
            <div className="mt-1 text-xs text-slate-500">{r.assignedAgentName ?? "Unassigned"} · {fmtDate(r.createdDate)}</div>
          </Link>
        )}
      />
      {data?.incomplete && <p role="alert" data-testid="list-incomplete" className="border-t border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-800">Search results are incomplete: too many inquiries match. Use a more specific search or filters.</p>}
      {cursor && <div className="border-t border-slate-100 p-3 text-center"><Button variant="secondary" onClick={more} loading={loadingMore}>Load more</Button></div>}
    </Card>
  );
}
