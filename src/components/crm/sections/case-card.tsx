"use client";
import { useState } from "react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/dialog";
import { Field } from "@/components/ui/label";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/states";
import { useFetch } from "@/components/crm/use-fetch";
import { api, act } from "@/lib/api-client";
import { fmtDate, fmtDateTime } from "@/lib/dates";
import { formatMinor } from "@/lib/money";
import type { CaseStatus } from "@/lib/constants";
import type { InquiryDoc } from "@/lib/types";
import { CaseBadge } from "./case-badge";
import type { XPerms } from "./types";

type CaseData = {
  status: CaseStatus; details: NonNullable<InquiryDoc["caseDetails"]>; assignedAgentName: string | null; allowedNext: CaseStatus[];
  history: { id: string; from: CaseStatus; to: CaseStatus; remarks: string; byName: string; at: string; details: Record<string, unknown> }[];
};

export function CaseCard({ inquiryId, xperms, archived }: { inquiryId: string; xperms: XPerms; archived?: boolean }) {
  const { data, error, reload } = useFetch<CaseData>(xperms.casesView ? `/api/inquiries/${inquiryId}/case` : null);
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState<CaseStatus | "">("");
  const [remarks, setRemarks] = useState("");
  const [f, setF] = useState({ newLoan: "", reloanDate: "", reloanRemarks: "", amount: "", remaining: "", pcRemarks: "", reason: "", confirm: false });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  if (!xperms.casesView) return null;

  const needsApprove = (s: string) => s === "PART_CLOSED" || s === "CLOSED";
  const options = (data?.allowedNext ?? []).filter((s) => !needsApprove(s) || xperms.caseApprove);
  const canChange = xperms.caseUpdate && !archived && options.length > 0;
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF({ ...f, [k]: v });

  function start() {
    setTo(options[0] ?? ""); setRemarks(""); setErr("");
    setF({ newLoan: "", reloanDate: "", reloanRemarks: "", amount: "", remaining: "", pcRemarks: "", reason: "", confirm: false });
    setOpen(true);
  }
  async function submit() {
    if (!to) return;
    const details: Record<string, unknown> = {};
    if (to === "RELOAN") details.reloan = { newLoanRequirement: f.newLoan.replace(/,/g, ""), reloanDate: f.reloanDate, remarks: f.reloanRemarks };
    if (to === "PART_CLOSED") details.partClosed = { amount: f.amount.replace(/,/g, ""), remaining: f.remaining.replace(/,/g, ""), remarks: f.pcRemarks };
    if (to === "CLOSED") details.closed = { reason: f.reason };
    setErr(""); setBusy(true);
    const ok = await act(() => api(`/api/inquiries/${inquiryId}/case`, { method: "POST", json: { status: to, remarks, details, ...(to === "CLOSED" ? { confirm: f.confirm } : {}) } }), "Case status updated");
    setBusy(false);
    if (ok) { setOpen(false); reload(); }
  }

  return (
    <Card>
      <CardHeader title="Case management" description="Case lifecycle — separate from the application status and from EMI payment status"
        action={canChange ? <Button size="sm" variant="secondary" onClick={start}>Change case status</Button> : undefined} />
      {error ? <p role="alert" className="px-5 py-4 text-sm text-red-600">{error}</p> : !data ? <div className="space-y-2 p-5"><Skeleton className="h-6 w-1/3" /><Skeleton className="h-16 w-full" /></div> : (
        <CardBody className="space-y-4">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
            <div><p className="text-xs text-slate-500">Case status</p><CaseBadge status={data.status} /></div>
            <div><p className="text-xs text-slate-500">Assigned agent</p><p className="font-medium text-slate-900">{data.assignedAgentName ?? "Unassigned"}</p></div>
          </div>
          {data.details.reloan && <p className="text-sm text-slate-700"><b>Reloan:</b> new loan requirement {formatMinor(data.details.reloan.newLoanRequirementMinor)} (from {fmtDate(data.details.reloan.reloanDate)}) — {data.details.reloan.remarks}</p>}
          {data.details.partClosed && <p className="text-sm text-slate-700"><b>Part closure:</b> paid {formatMinor(data.details.partClosed.amountMinor)}, remaining {formatMinor(data.details.partClosed.remainingMinor)} — approved by {data.details.partClosed.approvedByName}. {data.details.partClosed.remarks}</p>}
          {data.details.closed && <p className="text-sm text-slate-700"><b>Closed:</b> {data.details.closed.reason} — confirmed by {data.details.closed.confirmedByName}</p>}
          <div>
            <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">Status history</p>
            {!data.history.length ? <p className="text-sm text-slate-500">No case status changes yet.</p> : (
              <ol>
                {data.history.map((h) => (
                  <li key={h.id} className="relative border-l border-slate-200 pb-3 pl-5 last:pb-0">
                    <span className="absolute -left-[5px] top-1.5 h-2.5 w-2.5 rounded-full bg-indigo-500" />
                    <p className="text-sm text-slate-800">{h.from.replace("_", " ")} → {h.to.replace("_", " ")}{h.remarks ? ` — ${h.remarks}` : ""}</p>
                    <p className="text-xs text-slate-400">{h.byName} · {fmtDateTime(h.at)}</p>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </CardBody>
      )}
      <Modal open={open} onOpenChange={setOpen} title="Change case status" description={data ? `Currently ${data.status.replace("_", " ")}` : undefined}>
        <div className="space-y-4">
          <Field label="New case status"><Select value={to} onChange={(e) => setTo(e.target.value as CaseStatus)}>{options.map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}</Select></Field>
          {to === "RELOAN" && (<>
            <Field label="New loan requirement (₹) *"><Input inputMode="decimal" value={f.newLoan} onChange={(e) => set("newLoan", e.target.value)} /></Field>
            <Field label="Reloan date *"><Input type="date" value={f.reloanDate} onChange={(e) => set("reloanDate", e.target.value)} /></Field>
            <Field label="Reloan remarks *"><Textarea rows={2} value={f.reloanRemarks} onChange={(e) => set("reloanRemarks", e.target.value)} /></Field>
            <p className="text-xs text-slate-500">A reloan is a new loan to the same customer.</p>
          </>)}
          {to === "PART_CLOSED" && (<>
            <Field label="Partial closure amount (₹) *"><Input inputMode="decimal" value={f.amount} onChange={(e) => set("amount", e.target.value)} /></Field>
            <Field label="Remaining outstanding (₹) *"><Input inputMode="decimal" value={f.remaining} onChange={(e) => set("remaining", e.target.value)} /></Field>
            <Field label="Closure remarks / approval details *"><Textarea rows={2} value={f.pcRemarks} onChange={(e) => set("pcRemarks", e.target.value)} /></Field>
            <p className="text-xs text-slate-500">A part-closed case is not a fully closed loan. It records your approval.</p>
          </>)}
          {to === "CLOSED" && (<>
            <Field label="Closure reason *"><Textarea rows={2} value={f.reason} onChange={(e) => set("reason", e.target.value)} /></Field>
            <label className="flex items-start gap-2 text-sm text-slate-700"><input type="checkbox" className="mt-1 h-4 w-4 accent-indigo-700" checked={f.confirm} onChange={(e) => set("confirm", e.target.checked)} /> I confirm this case should be closed. A closed case cannot be changed.</label>
          </>)}
          <Field label="Remarks"><Textarea rows={2} value={remarks} onChange={(e) => setRemarks(e.target.value)} /></Field>
          {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button loading={busy} disabled={!to || (to === "CLOSED" && !f.confirm)} onClick={submit}>Update case status</Button>
          </div>
        </div>
      </Modal>
    </Card>
  );
}
