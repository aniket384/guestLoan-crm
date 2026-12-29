"use client";
import { ListNotice, useLimit, type PageMeta } from "./list-notice";
import { useMemo, useState } from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { CheckCircle2, ExternalLink, Mail } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/dialog";
import { Field } from "@/components/ui/label";
import { Input, Textarea } from "@/components/ui/input";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { DataTable } from "./data-table";
import { useFetch } from "./use-fetch";
import { api, act } from "@/lib/api-client";
import { fmtDateTime } from "@/lib/dates";
import { MAIL_LABEL, mailTemplate, type MailKind } from "@/lib/mail-templates";
import type { MailRow } from "@/lib/services/mails";

export function MailQueue({ kind, canSend, company }: { kind: MailKind; canSend: boolean; company: string }) {
  const pg = useLimit();
  const { data, loading, error, reload } = useFetch<{ items: MailRow[]; meta: PageMeta; sender?: { from: string | null; canDeliver: boolean } }>(`/api/mail/${kind}?limit=${pg.limit}`);
  const [sel, setSel] = useState<MailRow | null>(null);
  const [filter, setFilter] = useState<"all" | "pending" | "sent">("all");
  const rows = (data?.items ?? []).filter((r) => filter === "all" || (filter === "sent" ? !!r.mail : !r.mail));

  const columns = useMemo<ColumnDef<MailRow, unknown>[]>(() => [
    { header: "Inquiry", cell: ({ row }) => <Link className="font-medium text-indigo-700 hover:underline" href={`/inquiries/${row.original.id}`}>{row.original.inquiryNo}</Link> },
    { header: "Customer", cell: ({ row }) => <div><div className="font-medium text-slate-900">{row.original.customerName}</div><div className="text-xs text-slate-500">{row.original.customerEmail}</div></div> },
    { header: "Status", cell: ({ row }) => <StatusBadge status={row.original.status} /> },
    { header: "Agent", cell: ({ row }) => row.original.agent ?? "—" },
    { header: "Mail", cell: ({ row }) => row.original.mail ? <div><Badge tone="green">Sent{row.original.mail.count > 1 ? ` ×${row.original.mail.count}` : ""}</Badge><div className="mt-1 text-xs text-slate-500">{fmtDateTime(row.original.mail.sentAt)} · {row.original.mail.byName}</div></div> : <Badge tone="orange">Not sent</Badge> },
    { header: "", id: "a", cell: ({ row }) => <Button size="sm" variant={row.original.mail ? "secondary" : "default"} onClick={() => setSel(row.original)}><Mail className="h-3.5 w-3.5" /> {row.original.mail ? "View / resend" : canSend ? "Compose" : "View"}</Button> },
  ], [canSend]);

  return (
    <Card>
      <div role="tablist" className="flex gap-1 border-b border-slate-100 px-3 pt-2">
        {([["all", "All"], ["pending", "Not sent"], ["sent", "Sent"]] as const).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={filter === k} onClick={() => setFilter(k)} className={`border-b-2 px-3 py-2.5 text-sm font-medium ${filter === k ? "border-indigo-700 text-indigo-800" : "border-transparent text-slate-500"}`}>{l}</button>
        ))}
      </div>
      {error && <p role="alert" className="px-4 py-3 text-sm text-red-600">{error}</p>}
      <DataTable data={rows} columns={columns} loading={loading} emptyTitle="No approved applications" emptyHint="Applications appear here once their status is Approved or Completed."
        card={(r) => (
          <div>
            <div className="flex items-start justify-between gap-2"><Link href={`/inquiries/${r.id}`} className="font-medium text-indigo-700">{r.inquiryNo}</Link>{r.mail ? <Badge tone="green">Sent</Badge> : <Badge tone="orange">Not sent</Badge>}</div>
            <p className="text-sm text-slate-900">{r.customerName}</p><p className="break-all text-xs text-slate-500">{r.customerEmail}</p>
            <Button size="sm" className="mt-2" variant="secondary" onClick={() => setSel(r)}><Mail className="h-3.5 w-3.5" /> {r.mail ? "View / resend" : canSend ? "Compose" : "View"}</Button>
          </div>
        )} />
      <ListNotice meta={data?.meta} onMore={pg.more} noun="applications" />
      {sel && <Composer key={sel.id} kind={kind} row={sel} canSend={canSend} company={company} sender={data?.sender} onClose={() => setSel(null)} onDone={reload} />}
    </Card>
  );
}

function Composer({ kind, row, canSend, company, sender, onClose, onDone }: { kind: MailKind; row: MailRow; canSend: boolean; company: string; sender?: { from: string | null; canDeliver: boolean }; onClose: () => void; onDone: () => void }) {
  const t = mailTemplate(kind, { customerName: row.customerName, inquiryNo: row.inquiryNo, company });
  const [subject, setSubject] = useState(row.mail?.subject ?? t.subject);
  const [body, setBody] = useState(row.mail?.body ?? t.body);
  const [remarks, setRemarks] = useState("");
  const [busy, setBusy] = useState(false);
  const mailto = `mailto:${encodeURIComponent(row.customerEmail)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} wide title={`${MAIL_LABEL[kind]} — ${row.inquiryNo}`} description={`${sender?.from ? `From: ${company} <${sender.from}> · ` : ""}To: ${row.customerEmail}`}>
      <div className="space-y-4">
        <Field label="Subject"><Input value={subject} onChange={(e) => setSubject(e.target.value)} readOnly={!canSend} /></Field>
        <Field label="Message"><Textarea rows={9} value={body} onChange={(e) => setBody(e.target.value)} readOnly={!canSend} /></Field>
        {canSend && <Field label="Remarks (internal)"><Input value={remarks} onChange={(e) => setRemarks(e.target.value)} /></Field>}
        {row.mail && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800">Last recorded as sent {fmtDateTime(row.mail.sentAt)} by {row.mail.byName}.</p>}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={onClose}>Close</Button>
          {canSend && (
            <>
              <Button variant="secondary" asChild><a href={mailto}><ExternalLink className="h-4 w-4" /> Open in email client</a></Button>
              <Button variant="success" loading={busy} disabled={subject.trim().length < 3 || body.trim().length < 10} onClick={async () => {
                setBusy(true);
                const ok = await act(() => api(`/api/mail/${kind}/${row.id}`, { method: "POST", json: { subject, body, remarks } }), sender?.canDeliver ? `${MAIL_LABEL[kind]} sent from ${sender.from}` : `${MAIL_LABEL[kind]} recorded as sent`);
                setBusy(false);
                if (ok) { onDone(); onClose(); }
              }}><CheckCircle2 className="h-4 w-4" /> {sender?.canDeliver ? (row.mail ? "Resend email" : "Send email") : "Mark as sent"}</Button>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}
