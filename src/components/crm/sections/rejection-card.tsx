"use client";
import { useState } from "react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/dialog";
import { Field } from "@/components/ui/label";
import { Select, Textarea } from "@/components/ui/input";
import { StatusBadge } from "@/components/ui/badge";
import { useFetch } from "@/components/crm/use-fetch";
import { api, act } from "@/lib/api-client";
import { fmtDateTime } from "@/lib/dates";
import type { InquiryDoc } from "@/lib/types";
import type { Settings } from "@/lib/services/settings";
import type { XPerms } from "./types";

type Hist = { items: { id: string; action: "REJECT" | "REOPEN"; reason: string; remarks: string; byName: string; at: string }[] };

export function RejectionCard({ inquiryId, xperms, archived }: { inquiryId: string; xperms: XPerms; archived?: boolean }) {
  const detail = useFetch<{ inquiry: InquiryDoc }>(`/api/inquiries/${inquiryId}`);
  const hist = useFetch<Hist>(`/api/inquiries/${inquiryId}/rejections`);
  const settings = useFetch<Settings>(xperms.appEdit ? "/api/settings" : null);
  const [mode, setMode] = useState<null | "reject" | "reopen">(null);
  const [reason, setReason] = useState("");
  const [remarks, setRemarks] = useState("");
  const [busy, setBusy] = useState(false);

  const inq = detail.data?.inquiry;
  if (!inq) return null;
  const rej = inq.rejection;
  const blocked = inq.status === "Approved" || inq.status === "Completed";
  const canReject = xperms.appEdit && !inq.rejected && !archived && !blocked;
  const hasHistory = !!hist.data?.items.length;
  if (!inq.rejected && !canReject && !hasHistory) return null;
  const reasons = settings.data?.rejectionReasons ?? [];

  function reload() { detail.reload(); hist.reload(); }
  async function submit() {
    setBusy(true);
    const ok = await act(
      () => mode === "reject"
        ? api(`/api/inquiries/${inquiryId}/reject`, { method: "POST", json: { reason, remarks } })
        : api(`/api/inquiries/${inquiryId}/reopen`, { method: "POST", json: { reason: remarks } }),
      mode === "reject" ? "Inquiry rejected" : "Inquiry reopened",
    );
    setBusy(false);
    if (ok) { setMode(null); reload(); window.location.reload(); }
  }

  return (
    <Card>
      <CardHeader title="Rejection" description="Rejected records cannot be approved until an admin reopens them"
        action={canReject ? <Button size="sm" variant="secondary" onClick={() => { setReason(reasons[0] ?? ""); setRemarks(""); setMode("reject"); }}>Reject</Button>
          : inq.rejected && xperms.admin ? <Button size="sm" variant="secondary" onClick={() => { setRemarks(""); setMode("reopen"); }}>Reopen</Button> : undefined} />
      <CardBody className="space-y-3">
        {inq.rejected && rej ? (
          <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            <p className="flex items-center gap-2"><StatusBadge status="Rejected" /> <b>{rej.reason}</b></p>
            {rej.remarks && <p className="mt-1 whitespace-pre-wrap">{rej.remarks}</p>}
            <p className="mt-1 text-xs">Rejected by {rej.rejectedByName} · {fmtDateTime(rej.rejectedAt)}</p>
          </div>
        ) : <p className="text-sm text-slate-500">This inquiry is not rejected.</p>}
        {hasHistory && (
          <ol>
            {hist.data!.items.map((h) => (
              <li key={h.id} className="relative border-l border-slate-200 pb-3 pl-5 last:pb-0">
                <span className={`absolute -left-[5px] top-1.5 h-2.5 w-2.5 rounded-full ${h.action === "REJECT" ? "bg-red-500" : "bg-emerald-500"}`} />
                <p className="text-sm text-slate-800">{h.action === "REJECT" ? "Rejected" : "Reopened"}: {h.reason}{h.action === "REJECT" && h.remarks ? ` — ${h.remarks}` : ""}</p>
                <p className="text-xs text-slate-400">{h.byName} · {fmtDateTime(h.at)}</p>
              </li>
            ))}
          </ol>
        )}
      </CardBody>
      <Modal open={mode !== null} onOpenChange={(o) => !o && setMode(null)} title={mode === "reject" ? "Reject this inquiry?" : "Reopen this inquiry?"}
        description={mode === "reject" ? "The rejection reason is recorded with your name and the date." : "Reopening is recorded in the rejection history with your reason."}>
        <div className="space-y-4">
          {mode === "reject" && (
            <Field label="Rejection reason *"><Select value={reason} onChange={(e) => setReason(e.target.value)}>{reasons.map((r) => <option key={r}>{r}</option>)}</Select></Field>
          )}
          <Field label={mode === "reject" ? "Additional remarks" : "Reason for reopening *"}><Textarea rows={3} value={remarks} onChange={(e) => setRemarks(e.target.value)} /></Field>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={() => setMode(null)}>Cancel</Button>
            <Button variant={mode === "reject" ? "destructive" : "default"} loading={busy} disabled={mode === "reject" ? !reason : remarks.trim().length < 3} onClick={submit}>{mode === "reject" ? "Reject inquiry" : "Reopen inquiry"}</Button>
          </div>
        </div>
      </Modal>
    </Card>
  );
}
