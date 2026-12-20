"use client";
import { loanLabel, LOAN_LABEL_TONE } from "@/lib/loan-label";
import { useMemo, useState } from "react";
import Link from "next/link";
import { Card, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/dialog";
import { Field } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/states";
import { useFetch } from "@/components/crm/use-fetch";
import { api, act } from "@/lib/api-client";
import { formatMinor, parseMoneyToMinor } from "@/lib/money";
import { fmtDate } from "@/lib/dates";
import { flatSchedule } from "@/lib/loan-calc";
import type { LoanDoc } from "@/lib/types";
import type { XPerms } from "./types";

type Resp = { items: LoanDoc[]; eligibility?: { eligible: boolean; reason: string } };
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

/** Loan summary for an inquiry, or the admin action to create the loan from an approved inquiry. */
export function LoanCard({ inquiryId, xperms, archived }: { inquiryId: string; xperms: XPerms; archived?: boolean }) {
  const { data, loading, reload } = useFetch<Resp>(xperms.loansView ? `/api/loans?inquiryId=${inquiryId}` : null);
  const [create, setCreate] = useState(false);
  if (!xperms.loansView) return null;
  if (loading && !data) return <Card><CardHeader title="Loan" /><div className="p-5"><Skeleton className="h-10 w-full" /></div></Card>;
  const loans = data?.items ?? [];
  const active = loans.find((l) => l.status === "ACTIVE") ?? loans[0];
  const canCreate = xperms.loansManage && !archived && !active && data?.eligibility?.eligible;
  if (!active && !xperms.loansManage) return null;
  return (
    <Card>
      <CardHeader title="Loan" description="Disbursed loan and repayment schedule" action={canCreate ? <Button size="sm" onClick={() => setCreate(true)}>Create loan</Button> : undefined} />
      {active ? (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-5">
          <div className="min-w-0 text-sm">
            <p className="font-medium text-slate-900">{active.loanNo} <Badge tone={LOAN_LABEL_TONE[loanLabel(active)]}>{loanLabel(active)}</Badge></p>
            <p className="text-xs text-slate-500">{formatMinor(active.loanAmountMinor)} · EMI {formatMinor(active.emiAmountMinor)} × {active.tenureMonths} · disbursed {fmtDate(active.disbursementDate)}</p>
          </div>
          <Link href={`/loans/${active.id}`} className="text-sm font-medium text-indigo-700 hover:underline">View loan &amp; EMI schedule</Link>
        </div>
      ) : (
        <p className="px-5 py-6 text-sm text-slate-500">{data?.eligibility?.eligible ? "No loan has been created for this inquiry yet." : `A loan cannot be created yet: ${data?.eligibility?.reason ?? "not eligible"}.`}</p>
      )}
      {create && <CreateLoanDialog inquiryId={inquiryId} onClose={() => setCreate(false)} onDone={() => { setCreate(false); reload(); }} />}
    </Card>
  );
}

function CreateLoanDialog({ inquiryId, onClose, onDone }: { inquiryId: string; onClose: () => void; onDone: () => void }) {
  const [v, setV] = useState({ loanAmount: "", disbursedAmount: "", disbursementDate: today(), processingFee: "0", rate: "12", tenure: "12", firstEmiDate: today() });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement>) => setV((s) => ({ ...s, [k]: e.target.value }));
  const preview = useMemo(() => {
    try {
      const p = parseMoneyToMinor(v.loanAmount); const t = Number(v.tenure); const r = Number(v.rate);
      if (!p || !Number.isInteger(t) || t < 1 || t > 120 || !(r >= 0)) return null;
      const s = flatSchedule(p, r, t);
      return { emi: s.rows[0].amountMinor, interest: s.totalInterestMinor, total: s.totalPayableMinor };
    } catch { return null; }
  }, [v.loanAmount, v.tenure, v.rate]);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const ok = await act(() => api("/api/loans", { method: "POST", json: {
      inquiryId, loanAmount: v.loanAmount, disbursedAmount: v.disbursedAmount || v.loanAmount, disbursementDate: v.disbursementDate, processingFee: v.processingFee || "0",
      annualRatePct: Number(v.rate), tenureMonths: Number(v.tenure), firstEmiDate: v.firstEmiDate } }), "Loan created");
    setBusy(false);
    if (ok) onDone();
  }
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} wide title="Create loan" description="The full EMI schedule is generated from these terms (flat rate).">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Loan amount (₹) *"><Input inputMode="decimal" value={v.loanAmount} onChange={set("loanAmount")} required /></Field>
          <Field label="Disbursed amount (₹) *" hint="Leave empty to use the loan amount"><Input inputMode="decimal" value={v.disbursedAmount} onChange={set("disbursedAmount")} /></Field>
          <Field label="Disbursement date *"><Input type="date" value={v.disbursementDate} onChange={set("disbursementDate")} required /></Field>
          <Field label="Processing fee (₹)"><Input inputMode="decimal" value={v.processingFee} onChange={set("processingFee")} /></Field>
          <Field label="Interest rate (% per year, flat) *"><Input inputMode="decimal" value={v.rate} onChange={set("rate")} required /></Field>
          <Field label="Tenure (months) *"><Input type="number" min={1} max={120} value={v.tenure} onChange={set("tenure")} required /></Field>
          <Field label="First EMI date *" className="sm:col-span-2"><Input type="date" value={v.firstEmiDate} onChange={set("firstEmiDate")} required /></Field>
        </div>
        {preview && <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">EMI {formatMinor(preview.emi)} · total interest {formatMinor(preview.interest)} · total payable {formatMinor(preview.total)}</p>}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" loading={busy}>Create loan</Button></div>
      </form>
    </Modal>
  );
}
