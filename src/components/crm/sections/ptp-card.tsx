"use client";
import { useState } from "react";
import Link from "next/link";
import { CalendarClock } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/badge";
import { PtpDialog } from "@/components/crm/emi-dialogs";
import { useFetch } from "@/components/crm/use-fetch";
import { PtpActionDialog } from "@/app/(app)/promises/promise-manager";
import { formatMinor } from "@/lib/money";
import { fmtDate } from "@/lib/dates";
import type { EmiView } from "@/lib/services/collections";
import type { PtpRow } from "@/lib/services/ptp";
import type { XPerms } from "./types";

/** Promises to Pay for one inquiry, with a record-promise action on open EMIs. */
export function PtpCard({ inquiryId, xperms, archived }: { inquiryId: string; xperms: XPerms; archived?: boolean }) {
  const ptps = useFetch<{ items: PtpRow[] }>(xperms.ptpView ? `/api/ptp?inquiryId=${inquiryId}&limit=100` : null);
  const emis = useFetch<{ items: EmiView[] }>(xperms.ptpManage ? `/api/emis?inquiryId=${inquiryId}` : null);
  const [rec, setRec] = useState<EmiView | null>(null);
  const [sel, setSel] = useState<PtpRow | null>(null);
  if (!xperms.ptpView) return null;
  const open = (emis.data?.items ?? []).filter((e) => e.open && !e.superseded);
  return (
    <Card>
      <CardHeader title={<span className="flex items-center gap-2"><CalendarClock className="h-4 w-4 text-indigo-600" /> Promises to pay</span>} description="A promise is not a payment and never reduces the balance"
        action={<Link href="/promises" className="text-xs font-medium text-indigo-700 hover:underline">All promises</Link>} />
      {xperms.ptpManage && !archived && open.length > 0 && (
        <div className="flex flex-wrap gap-2 border-b border-slate-100 px-4 py-3 sm:px-5">
          {open.slice(0, 6).map((e) => <Button key={e.id} size="sm" variant="secondary" onClick={() => setRec(e)}>Promise for EMI #{e.installmentNo}</Button>)}
        </div>
      )}
      {!ptps.data?.items.length ? <p className="px-5 py-6 text-center text-sm text-slate-500">No promises recorded.</p> : (
        <ul className="divide-y divide-slate-100">
          {ptps.data.items.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
              <div className="min-w-0"><p className="text-sm font-medium text-slate-900">EMI #{p.installmentNo ?? ""} · {formatMinor(p.promisedAmountMinor)} on {fmtDate(p.ptpDate)}</p><p className="text-xs text-slate-500">{p.followUpStatus} · by {p.recordedByName}</p></div>
              <div className="flex items-center gap-2"><StatusBadge status={p.effectiveStatus} /><Button size="sm" variant="ghost" onClick={() => setSel(p)}>{xperms.ptpManage ? "Follow up" : "Details"}</Button></div>
            </li>
          ))}
        </ul>
      )}
      <PtpDialog emi={rec} onClose={() => setRec(null)} onDone={() => { ptps.reload(); emis.reload(); }} />
      <PtpActionDialog row={sel} onClose={() => setSel(null)} onDone={ptps.reload} />
    </Card>
  );
}
