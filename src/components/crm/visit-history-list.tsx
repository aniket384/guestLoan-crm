"use client";
import { useState } from "react";
import { MapPin, Plus } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/states";
import { fmtDateTime } from "@/lib/dates";
import type { VisitView } from "@/lib/services/visits";
import type { PageMeta } from "./list-notice";
import { useFetch } from "./use-fetch";
import { AssignVisitDialog, RecordVisitDialog, VisitDetailDialog, VisitStatusBadge } from "./visit-dialogs";
import type { XPerms } from "./sections/types";

/** Field-visit history for one inquiry/loan. Reusable on the inquiry page and the loan details page. */
export function VisitHistoryList({ inquiryId, xperms, archived }: {
  inquiryId: string; xperms: Pick<XPerms, "visitsView" | "visitsAssign" | "visitsRecord" | "admin">; archived?: boolean;
}) {
  const { data, loading, error, reload } = useFetch<{ items: VisitView[]; meta: PageMeta }>(xperms.visitsView ? `/api/visits?inquiryId=${inquiryId}&limit=50` : null);
  const [open, setOpen] = useState<string | null>(null);
  const [assign, setAssign] = useState(false);
  const [rec, setRec] = useState<VisitView | null>(null);
  const inq = useFetch<{ inquiry: { id: string; inquiryNo: string; customerName: string; assignedAgentId: string | null; assignedAgentName: string | null } }>(assign ? `/api/inquiries/${inquiryId}` : null);
  if (!xperms.visitsView) return null;
  const items = data?.items ?? [];
  return (
    <Card>
      <CardHeader title="Field visits" description="Home / office visits, photos and location"
        action={xperms.visitsAssign && !archived ? <Button size="sm" variant="secondary" onClick={() => setAssign(true)}><Plus className="h-3.5 w-3.5" /> Assign visit</Button> : undefined} />
      {loading && !data ? <div className="space-y-2 p-5"><Skeleton className="h-6 w-full" /><Skeleton className="h-6 w-2/3" /></div>
        : error ? <p role="alert" className="px-5 py-6 text-sm text-red-600">{error}</p>
        : !items.length ? <p className="px-5 py-8 text-center text-sm text-slate-500">No field visits for this customer.</p>
        : (
          <ul className="divide-y divide-slate-100">
            {items.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
                <button type="button" onClick={() => setOpen(v.id)} className="min-w-0 flex-1 text-left">
                  <p className="flex items-center gap-1.5 text-sm font-medium text-slate-900"><MapPin className="h-3.5 w-3.5 text-slate-400" /> {v.assignedAgentName ?? "—"}{v.visitType ? ` · ${v.visitType}` : ""}</p>
                  <p className="text-xs text-slate-500">{v.visitAt ? `Visited ${fmtDateTime(v.visitAt)}` : v.scheduledFor ? `Scheduled ${fmtDateTime(v.scheduledFor)}` : `Assigned ${fmtDateTime(v.createdAt)}`} · {v.photoCount} photo(s)</p>
                </button>
                <div className="flex items-center gap-2"><VisitStatusBadge status={v.status} />
                  {xperms.visitsRecord && (v.status === "ASSIGNED" || v.status === "NOT_AVAILABLE") && <Button size="sm" onClick={() => setRec(v)}>Record visit</Button>}</div>
              </li>
            ))}
          </ul>
        )}
      <VisitDetailDialog visitId={open} onClose={() => setOpen(null)} canRecord={xperms.visitsRecord} canAssign={xperms.visitsAssign} onChanged={reload} />
      <RecordVisitDialog visit={rec} onClose={() => setRec(null)} onDone={reload} />
      <AssignVisitDialog open={assign && !!inq.data} inquiry={inq.data?.inquiry ?? null} onClose={() => setAssign(false)} onDone={reload} canListAgents={xperms.admin} />
    </Card>
  );
}
