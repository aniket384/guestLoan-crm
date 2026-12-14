"use client";
import { useState } from "react";
import { PhoneCall, Plus } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/states";
import { fmtDate, fmtDateTime } from "@/lib/dates";
import type { CallView } from "@/lib/services/calls";
import type { PageMeta } from "./list-notice";
import { useFetch } from "./use-fetch";
import { LogCallDialog } from "./log-call-dialog";
import type { XPerms } from "./sections/types";

export function FollowUpBadge({ c }: { c: Pick<CallView, "followUpOpen" | "followUpState" | "followUpDate"> }) {
  if (!c.followUpDate) return null;
  if (!c.followUpOpen) return <Badge tone="neutral">Follow-up closed</Badge>;
  return <Badge tone={c.followUpState === "overdue" ? "red" : c.followUpState === "due" ? "orange" : "blue"}>{c.followUpState === "overdue" ? "Follow-up overdue" : c.followUpState === "due" ? "Follow-up today" : "Follow-up upcoming"} · {fmtDate(c.followUpDate)}</Badge>;
}

/** Call history for one inquiry/loan. Reusable on the inquiry page and the loan details page. */
export function CallHistoryList({ inquiryId, xperms, archived }: { inquiryId: string; xperms: Pick<XPerms, "callsView" | "callsManage">; archived?: boolean }) {
  const { data, loading, error, reload } = useFetch<{ items: CallView[]; meta: PageMeta }>(xperms.callsView ? `/api/calls?inquiryId=${inquiryId}&limit=50` : null);
  const [log, setLog] = useState(false);
  const [done, setDone] = useState<CallView | null>(null);
  const inq = useFetch<{ inquiry: { id: string; inquiryNo: string; customerName: string; assignedAgentId: string | null; assignedAgentName: string | null } }>(log ? `/api/inquiries/${inquiryId}` : null);
  if (!xperms.callsView) return null;
  const items = data?.items ?? [];
  return (
    <Card>
      <CardHeader title="Collection calls" description="Call history and follow-ups (separate from payment status)"
        action={xperms.callsManage && !archived ? <Button size="sm" variant="secondary" onClick={() => setLog(true)}><Plus className="h-3.5 w-3.5" /> Log call</Button> : undefined} />
      {loading && !data ? <div className="space-y-2 p-5"><Skeleton className="h-6 w-full" /><Skeleton className="h-6 w-2/3" /></div>
        : error ? <p role="alert" className="px-5 py-6 text-sm text-red-600">{error}</p>
        : !items.length ? <p className="px-5 py-8 text-center text-sm text-slate-500">No calls logged for this customer.</p>
        : (
          <ul className="divide-y divide-slate-100">
            {items.map((c) => (
              <li key={c.id} className="space-y-1 px-4 py-3 sm:px-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="flex items-center gap-1.5 text-sm font-medium text-slate-900"><PhoneCall className="h-3.5 w-3.5 text-slate-400" /> {c.callStatus}<span className="font-normal text-slate-500"> · {c.createdByName}</span></p>
                  <div className="flex items-center gap-2"><FollowUpBadge c={c} />{xperms.callsManage && c.followUpOpen && <Button size="sm" variant="success" onClick={() => setDone(c)}>Complete</Button>}</div>
                </div>
                <p className="text-xs text-slate-500">{fmtDateTime(c.callAt)}{c.feedback ? ` · ${c.feedback}` : ""}</p>
                {c.remarks && <p className="whitespace-pre-wrap text-sm text-slate-700">{c.remarks}</p>}
              </li>
            ))}
          </ul>
        )}
      <LogCallDialog open={log && !!inq.data} inquiry={inq.data?.inquiry ?? null} onClose={() => setLog(false)} onDone={reload} />
      <LogCallDialog open={!!done} completeFollowUpOf={done ? { id: done.id, customerName: done.customerName } : null} onClose={() => setDone(null)} onDone={reload} />
    </Card>
  );
}
