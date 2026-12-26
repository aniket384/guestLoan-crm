"use client";
import { useState } from "react";
import { Card, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/dialog";
import { Field } from "@/components/ui/label";
import { Input, Textarea } from "@/components/ui/input";
import { Empty, Skeleton } from "@/components/ui/states";
import { useFetch } from "@/components/crm/use-fetch";
import { api, act } from "@/lib/api-client";
import { formatMinor, minorToInput } from "@/lib/money";
import { fmtDate } from "@/lib/dates";
import type { ExtensionDoc, LoanDoc } from "@/lib/types";
import type { LoanSummary } from "@/lib/services/loans";
import { EXT_TONE } from "../ext-tone";

export type ExtPerms = { admin: boolean; extendRequest: boolean; extendApprove: boolean };
const OPEN = ["DRAFT", "SUBMITTED", "UNDER_REVIEW", "APPROVED"];
const label = (s: string) => s.replace("_", " ");

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return <div className="min-w-0"><dt className="text-xs font-medium uppercase tracking-wide text-slate-500">{k}</dt><dd className="mt-0.5 text-sm text-slate-900">{v}</dd></div>;
}

export function ExtensionPanel({ loanId, userId, loan, summary, extensions, perms, onChanged }: {
  loanId: string; userId: string; loan: LoanDoc; summary: LoanSummary; extensions: ExtensionDoc[]; perms: ExtPerms; onChanged: () => void;
}) {
  const [req, setReq] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const hasOpen = extensions.some((e) => OPEN.includes(e.status));
  const canRequest = perms.extendRequest && loan.status === "ACTIVE" && !hasOpen && summary.remainingOutstandingMinor > 0;
  return (
    <Card>
      <CardHeader title="Loan extension" description="Extend the remaining tenure under an approval workflow. The original schedule and all payments are preserved."
        action={canRequest ? <Button size="sm" onClick={() => setReq(true)}>Request extension</Button> : undefined} />
      {!extensions.length ? <Empty title="No extension requests" hint={canRequest ? undefined : "An extension can be requested on an active loan with an outstanding balance."} /> : (
        <ul className="divide-y divide-slate-100">
          {extensions.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
              <div className="min-w-0 text-sm">
                <p className="font-medium text-slate-900">+{e.approvedExtraMonths ?? e.requestedExtraMonths} months · EMI {formatMinor(e.approvedEmiMinor ?? e.proposedEmiMinor)}</p>
                <p className="text-xs text-slate-500">Requested {fmtDate(e.requestedAt.slice(0, 10))} by {e.requestedByName}</p>
              </div>
              <div className="flex items-center gap-2"><Badge tone={EXT_TONE[e.status]}>{label(e.status)}</Badge><Button size="sm" variant="secondary" onClick={() => setOpenId(e.id)}>Open</Button></div>
            </li>
          ))}
        </ul>
      )}
      {req && <RequestDialog loanId={loanId} loan={loan} summary={summary} onClose={() => setReq(false)} onDone={() => { setReq(false); onChanged(); }} />}
      {openId && <ExtensionDialog id={openId} userId={userId} perms={perms} onClose={() => setOpenId(null)} onChanged={onChanged} />}
    </Card>
  );
}

function RequestDialog({ loanId, loan, summary, onClose, onDone }: { loanId: string; loan: LoanDoc; summary: LoanSummary; onClose: () => void; onDone: () => void }) {
  const [v, setV] = useState({ months: "6", emi: minorToInput(loan.emiAmountMinor), reason: "" });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV((s) => ({ ...s, [k]: e.target.value }));
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const ok = await act(() => api(`/api/loans/${loanId}/extensions`, { method: "POST", json: { requestedExtraMonths: Number(v.months), proposedEmi: v.emi, reason: v.reason } }), "Extension request saved as draft");
    setBusy(false);
    if (ok) onDone();
  }
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} wide title="Request loan extension" description={`${loan.loanNo} · ${loan.customerName}`}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <dl className="grid gap-3 rounded-lg bg-slate-50 p-3 sm:grid-cols-3">
          <Row k="Original loan amount" v={formatMinor(loan.loanAmountMinor)} /><Row k="Loan start date" v={fmtDate(loan.disbursementDate)} /><Row k="Current outstanding" v={formatMinor(summary.remainingOutstandingMinor)} />
          <Row k="Existing EMI" v={formatMinor(loan.emiAmountMinor)} /><Row k="Existing tenure" v={`${loan.tenureMonths} months`} /><Row k="Next EMI" v={fmtDate(summary.nextEmiDate)} />
        </dl>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Requested extension (months) *"><Input type="number" min={1} max={60} value={v.months} onChange={set("months")} required /></Field>
          <Field label="Proposed new EMI (₹) *" hint="Approvers may change this"><Input inputMode="decimal" value={v.emi} onChange={set("emi")} required /></Field>
          <Field label="Reason *" className="sm:col-span-2"><Textarea rows={3} value={v.reason} onChange={set("reason")} required /></Field>
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" loading={busy}>Save draft</Button></div>
      </form>
    </Modal>
  );
}

type Detail = {
  extension: ExtensionDoc & { reference?: unknown; cancelReason?: string | null };
  loan: { id: string; loanNo: string; annualRatePct: number; scheduleVersion: number };
  live: { remaining: number; outstandingMinor: number; outstandingPrincipalMinor: number } | null;
  reference: { referenceEmiMinor: number; referenceTotalMinor: number; referenceInterestMinor: number; differsFromReference: boolean } | null;
};

function ExtensionDialog({ id, userId, perms, onClose, onChanged }: { id: string; userId: string; perms: ExtPerms; onClose: () => void; onChanged: () => void }) {
  const { data, reload } = useFetch<Detail>(`/api/extensions/${id}`);
  const [mode, setMode] = useState<null | "approve" | "reject" | "implement" | "cancel" | "edit">(null);
  const [f, setF] = useState({ months: "", emi: "", remarks: "", reason: "" });
  const [busy, setBusy] = useState(false);
  const e = data?.extension;
  const mine = !!e && (e.requestedBy === userId || perms.admin);

  async function run(path: string, json: unknown, ok: string, method = "POST") {
    setBusy(true);
    const done = await act(() => api(path, { method, json }), ok);
    setBusy(false);
    if (done) { setMode(null); reload(); onChanged(); }
  }
  const open = (m: typeof mode) => {
    if (e && (m === "approve" || m === "edit")) setF({ months: String(e.approvedExtraMonths ?? e.requestedExtraMonths), emi: minorToInput(e.approvedEmiMinor ?? e.proposedEmiMinor), remarks: "", reason: e.reason });
    else setF({ months: "", emi: "", remarks: "", reason: "" });
    setMode(m);
  };

  return (
    <Modal open onOpenChange={(o) => !o && onClose()} wide title="Extension request" description={e ? `${e.loanNo} · ${e.customerName}` : ""}>
      {!e ? <Skeleton className="h-40 w-full" /> : (
        <div className="space-y-4">
          <div className="flex items-center justify-between"><Badge tone={EXT_TONE[e.status]}>{label(e.status)}</Badge><span className="text-xs text-slate-500">Requested {fmtDate(e.requestedAt.slice(0, 10))} by {e.requestedByName}</span></div>
          <dl className="grid gap-3 sm:grid-cols-3">
            <Row k="Original loan amount" v={formatMinor(e.originalLoanAmountMinor)} /><Row k="Loan start" v={fmtDate(e.originalStartDate)} /><Row k="Original end" v={fmtDate(e.originalEndDate)} />
            <Row k="Outstanding at request" v={formatMinor(e.outstandingMinor)} /><Row k="Existing EMI" v={formatMinor(e.existingEmiMinor)} /><Row k="Existing tenure" v={`${e.existingTenureMonths} months`} />
            <Row k="Requested extension" v={`+${e.requestedExtraMonths} months`} /><Row k="Proposed EMI" v={formatMinor(e.proposedEmiMinor)} /><Row k="Reason" v={e.reason} />
            {e.approvedEmiMinor != null && <><Row k="Approved extension" v={`+${e.approvedExtraMonths} months`} /><Row k="Approved EMI" v={formatMinor(e.approvedEmiMinor)} />{!!e.extensionFeeMinor && <Row k="Extension fee" v={formatMinor(e.extensionFeeMinor)} />}<Row k="Approved by" v={`${e.approvedByName ?? "—"} · ${e.approvedAt ? fmtDate(e.approvedAt.slice(0, 10)) : ""}`} /></>}
            {e.approvalRemarks && <Row k="Approval remarks" v={e.approvalRemarks} />}
            {e.status === "REJECTED" && <Row k="Rejection reason" v={e.rejectionReason ?? "—"} />}
            {e.cancelReason && <Row k="Cancel reason" v={e.cancelReason} />}
            {e.status === "IMPLEMENTED" && <Row k="Effective" v={`${fmtDate(e.effectiveDate)} · schedule v${e.toScheduleVersion}`} />}
          </dl>
          {data.reference && data.live && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
              <p className="font-medium text-slate-800">Reference calculation <span className="font-normal text-slate-500">(flat {data.loan.annualRatePct}% on outstanding principal, for comparison only)</span></p>
              <p className="mt-1 text-slate-700">Outstanding now {formatMinor(data.live.outstandingMinor)} over {data.live.remaining} installments · reference EMI {formatMinor(data.reference.referenceEmiMinor)} for {data.live.remaining + (e.approvedExtraMonths ?? e.requestedExtraMonths)} installments (total {formatMinor(data.reference.referenceTotalMinor)}).</p>
              {data.reference.differsFromReference && <p className="mt-1 text-amber-700">The {e.approvedEmiMinor != null ? "approved" : "proposed"} EMI differs from the reference. Extension pricing is the approver’s decision; the system does not apply fees or extra interest on its own.</p>}
            </div>
          )}
          {mode === "approve" && (
            <div className="space-y-3 rounded-lg border border-indigo-200 p-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Approved extension (months)"><Input type="number" min={1} max={60} value={f.months} onChange={(x) => setF({ ...f, months: x.target.value })} /></Field>
                <Field label="Approved EMI (₹)"><Input inputMode="decimal" value={f.emi} onChange={(x) => setF({ ...f, emi: x.target.value })} /></Field>
                <Field label="Remarks" className="sm:col-span-2"><Textarea rows={2} value={f.remarks} onChange={(x) => setF({ ...f, remarks: x.target.value })} /></Field>
              </div>
              <div className="flex gap-2"><Button loading={busy} onClick={() => run(`/api/extensions/${id}/approve`, { approvedExtraMonths: Number(f.months), approvedEmi: f.emi, remarks: f.remarks }, "Extension approved")}>Confirm approval</Button><Button variant="secondary" onClick={() => setMode(null)}>Back</Button></div>
            </div>
          )}
          {mode === "edit" && (
            <div className="space-y-3 rounded-lg border border-slate-200 p-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Extension (months)"><Input type="number" min={1} max={60} value={f.months} onChange={(x) => setF({ ...f, months: x.target.value })} /></Field>
                <Field label="Proposed EMI (₹)"><Input inputMode="decimal" value={f.emi} onChange={(x) => setF({ ...f, emi: x.target.value })} /></Field>
                <Field label="Reason" className="sm:col-span-2"><Textarea rows={2} value={f.reason} onChange={(x) => setF({ ...f, reason: x.target.value })} /></Field>
              </div>
              <div className="flex gap-2"><Button loading={busy} onClick={() => run(`/api/extensions/${id}`, { requestedExtraMonths: Number(f.months), proposedEmi: f.emi, reason: f.reason }, "Draft updated", "PATCH")}>Save changes</Button><Button variant="secondary" onClick={() => setMode(null)}>Back</Button></div>
            </div>
          )}
          {(mode === "reject" || mode === "cancel") && (
            <div className="space-y-3 rounded-lg border border-red-200 p-3">
              <Field label={mode === "reject" ? "Rejection reason *" : "Reason (optional)"}><Textarea rows={2} value={f.reason} onChange={(x) => setF({ ...f, reason: x.target.value })} /></Field>
              <div className="flex gap-2">
                <Button variant="destructive" loading={busy} onClick={() => run(`/api/extensions/${id}/${mode}`, { reason: f.reason }, mode === "reject" ? "Extension rejected" : "Extension cancelled")}>{mode === "reject" ? "Confirm rejection" : "Confirm cancellation"}</Button>
                <Button variant="secondary" onClick={() => setMode(null)}>Back</Button>
              </div>
            </div>
          )}
          {mode === "implement" && (
            <div className="space-y-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              <p>Implementing replaces every unpaid installment with a new schedule under the approved terms. The old schedule, all payments and the audit trail are kept. This cannot be undone.</p>
              <div className="flex gap-2"><Button loading={busy} onClick={() => run(`/api/extensions/${id}/implement`, {}, "Extension implemented")}>Yes, implement now</Button><Button variant="secondary" onClick={() => setMode(null)}>Back</Button></div>
            </div>
          )}
          {!mode && (
            <div className="flex flex-wrap justify-end gap-2">
              {e.status === "DRAFT" && mine && perms.extendRequest && <><Button variant="secondary" onClick={() => open("edit")}>Edit</Button><Button loading={busy} onClick={() => run(`/api/extensions/${id}/submit`, {}, "Submitted for approval")}>Submit for approval</Button></>}
              {e.status === "SUBMITTED" && perms.extendApprove && <Button loading={busy} onClick={() => run(`/api/extensions/${id}/review`, {}, "Marked under review")}>Start review</Button>}
              {e.status === "UNDER_REVIEW" && perms.extendApprove && <Button onClick={() => open("approve")}>Approve…</Button>}
              {(e.status === "SUBMITTED" || e.status === "UNDER_REVIEW") && perms.extendApprove && <Button variant="destructive" onClick={() => open("reject")}>Reject…</Button>}
              {e.status === "APPROVED" && perms.extendApprove && <Button variant="success" onClick={() => open("implement")}>Implement…</Button>}
              {OPEN.includes(e.status) && mine && <Button variant="secondary" onClick={() => open("cancel")}>Cancel request</Button>}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
