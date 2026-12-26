"use client";
import { loanLabel, LOAN_LABEL_TONE } from "@/lib/loan-label";
import { Fragment, useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight, CalendarClock, Coins, Wallet, AlertTriangle, Landmark, Banknote, ListChecks } from "lucide-react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Empty, Skeleton } from "@/components/ui/states";
import { T, TableWrap, Td, Th, Tr } from "@/components/ui/table";
import { StatCard } from "@/components/crm/stat-card";
import { useFetch } from "@/components/crm/use-fetch";
import { formatMinor } from "@/lib/money";
import { fmtDate } from "@/lib/dates";
import type { getLoanDetail, ScheduleLine } from "@/lib/services/loans";
import { ExtensionPanel, type ExtPerms } from "./extension-panel";

export type LoanDetailData = Awaited<ReturnType<typeof getLoanDetail>>;
const verTone = (s: string) => (s === "VERIFIED" ? "green" : s === "PENDING_VERIFICATION" ? "orange" : s === "REVERSED" || s === "REJECTED" ? "red" : "neutral");

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return <div className="min-w-0"><dt className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</dt><dd className="mt-0.5 truncate text-sm text-slate-900">{value}</dd></div>;
}

function ScheduleTable({ rows, readOnly }: { rows: ScheduleLine[]; readOnly?: boolean }) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (id: string) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  if (!rows.length) return <Empty title="No installments" />;
  return (
    <TableWrap>
      <T className="min-w-[860px]">
        <thead><tr><Th>#</Th><Th>Due date</Th><Th>EMI</Th><Th>Principal</Th><Th>Interest</Th><Th>Paid (verified)</Th><Th>Outstanding</Th><Th>Status</Th><Th>History</Th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <Fragment key={r.id}>
              <Tr>
                <Td className="font-medium">{r.installmentNo}</Td>
                <Td>{fmtDate(r.dueDate)}{!readOnly && r.overdueDays > 0 && <span className="ml-1 text-xs text-red-600">({r.overdueDays}d late)</span>}</Td>
                <Td>{formatMinor(r.amountMinor)}</Td>
                <Td>{r.principalMinor === undefined ? "—" : formatMinor(r.principalMinor)}</Td>
                <Td>{r.interestMinor === undefined ? "—" : formatMinor(r.interestMinor)}</Td>
                <Td>{formatMinor(r.paidMinor)}</Td>
                <Td>{readOnly ? formatMinor(r.amountMinor - r.paidMinor) : formatMinor(r.outstandingMinor)}</Td>
                <Td><StatusBadge status={r.collectionStatus} /></Td>
                <Td>
                  <Button size="sm" variant="ghost" aria-expanded={open.has(r.id)} aria-label={`Payment history for installment ${r.installmentNo}`} onClick={() => toggle(r.id)}>
                    {open.has(r.id) ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}{r.payments.length}
                  </Button>
                </Td>
              </Tr>
              {open.has(r.id) && (
                <tr><td colSpan={9} className="bg-slate-50 px-4 py-3">
                  {!r.payments.length ? <p className="text-xs text-slate-500">No payments recorded.</p> : (
                    <ul className="space-y-1.5 text-xs text-slate-700">
                      {r.payments.map((p) => (
                        <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                          <span className="font-medium">{formatMinor(p.amountMinor)}</span><span>{fmtDate(p.collectedDate)}</span><span>{p.paymentMode} / {p.platform}</span>
                          {p.transactionId && <span className="font-mono">{p.transactionId}</span>}<span>by {p.enteredByName}</span>
                          <Badge tone={verTone(p.verificationStatus)}>{p.verificationStatus.replace("_", " ")}</Badge>
                          {p.remarks && <span className="text-slate-500">“{p.remarks}”</span>}
                        </li>
                      ))}
                    </ul>
                  )}
                </td></tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </T>
    </TableWrap>
  );
}

export function LoanDetail({ id, userId, perms }: { id: string; userId: string; perms: ExtPerms }) {
  const { data, error, loading, reload } = useFetch<LoanDetailData>(`/api/loans/${id}`);
  if (loading && !data) return <div className="space-y-4"><Skeleton className="h-24 w-full" /><Skeleton className="h-64 w-full" /></div>;
  if (error || !data) return <Card><Empty title="Loan not found" hint={error || "It may have been removed, or it is not assigned to you."} action={<Link className="text-sm text-indigo-700 hover:underline" href="/loans">Back to loans</Link>} /></Card>;
  const { loan, summary: s, schedule, firstThree, previousVersions, extensionHistory } = data;
  const ordinal = ["First", "Second", "Third"];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">{loan.loanNo} <Badge tone={LOAN_LABEL_TONE[loanLabel(loan)]}>{loanLabel(loan)}</Badge></h1>
          <p className="mt-1 text-sm text-slate-500">{loan.customerName} · <Link className="text-indigo-700 hover:underline" href={`/inquiries/${loan.inquiryId}`}>{data.inquiry.inquiryNo}</Link> · schedule v{loan.scheduleVersion}</p>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Total loan amount" value={formatMinor(s.totalLoanAmountMinor)} icon={Landmark} />
        <StatCard label="Total disbursed" value={formatMinor(s.totalDisbursedMinor)} icon={Banknote} tone="blue" />
        <StatCard label="Total EMI amount" value={formatMinor(s.totalEmiAmountMinor)} icon={ListChecks} tone="slate" sub={`${s.paidInstallments} of ${s.installments} installments paid`} />
        <StatCard label="Verified collected" value={formatMinor(s.totalVerifiedCollectedMinor)} icon={Wallet} tone="green" />
        <StatCard label="Remaining outstanding" value={formatMinor(s.remainingOutstandingMinor)} icon={Coins} tone="orange" />
        <StatCard label="Overdue amount" value={formatMinor(s.overdueAmountMinor)} icon={AlertTriangle} tone={s.overdueAmountMinor ? "red" : "green"} />
        {s.lateFeesMinor > 0 && <StatCard label="Late fees accrued" value={formatMinor(s.lateFeesMinor)} icon={AlertTriangle} tone="red" sub="Quote only; not added to EMI balance" />}
        <StatCard label="Next EMI date" value={fmtDate(s.nextEmiDate)} icon={CalendarClock} tone="indigo" />
      </div>

      {data.foreclosure && (
        <Card>
          <CardHeader title="Foreclosure quote" description="Amount to close this loan today (rules set in Settings)" />
          <CardBody>
            <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Outstanding principal" value={formatMinor(data.foreclosure.outstandingPrincipalMinor)} />
              <Field label="Late fees accrued" value={formatMinor(data.foreclosure.lateFeesMinor)} />
              <Field label={`Foreclosure charge (${data.foreclosure.chargePct}%)`} value={formatMinor(data.foreclosure.chargeMinor)} />
              <Field label="Payable to close" value={<b data-testid="foreclosure-payable">{formatMinor(data.foreclosure.payableMinor)}</b>} />
            </dl>
            <p className="mt-3 text-xs text-slate-500">Remaining EMIs without foreclosure total {formatMinor(data.foreclosure.outstandingTotalMinor)}. This is a quote; record the settlement as normal payments.</p>
          </CardBody>
        </Card>
      )}

      <Card>
        <CardHeader title="Loan information" />
        <CardBody>
          <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Loan number" value={loan.loanNo} />
            <Field label="Customer name" value={loan.customerName} />
            <Field label="Loan amount" value={formatMinor(loan.loanAmountMinor)} />
            <Field label="Disbursement date" value={fmtDate(loan.disbursementDate)} />
            <Field label="Disbursement amount" value={formatMinor(loan.disbursedAmountMinor)} />
            <Field label="Processing fee" value={formatMinor(loan.processingFeeMinor)} />
            <Field label="Interest (flat, yearly)" value={`${loan.annualRatePct}%`} />
            <Field label="Tenure" value={`${loan.tenureMonths} months`} />
            <Field label="Current EMI" value={formatMinor(loan.emiAmountMinor)} />
            <Field label="First EMI date" value={fmtDate(loan.firstEmiDate)} />
            <Field label="Collection agent" value={loan.assignedAgentName ?? "Unassigned"} />
          </dl>
          {firstThree.length > 0 && (
            <div className="mt-5 grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-3">
              {firstThree.map((e, i) => (
                <div key={e.installmentNo} className="rounded-lg border border-slate-200 p-3">
                  <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{ordinal[i]} EMI</p>
                  <p className="mt-1 text-sm text-slate-900">{fmtDate(e.dueDate)} · {formatMinor(e.amountMinor)}</p>
                  <div className="mt-1.5"><StatusBadge status={e.status} /></div>
                </div>
              ))}
            </div>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="EMI schedule" description={`All ${schedule.length} installments of the current schedule. Paid amounts count verified payments only.`} />
        <ScheduleTable rows={schedule} />
        {previousVersions.map((v) => (
          <details key={v.version} className="border-t border-slate-100 px-4 py-3 sm:px-5">
            <summary className="cursor-pointer text-sm font-medium text-slate-700">Replaced schedule v{v.version} (read-only, {v.rows.length} installments)</summary>
            <div className="mt-3"><ScheduleTable rows={v.rows} readOnly /></div>
          </details>
        ))}
      </Card>

      <ExtensionPanel loanId={id} userId={userId} loan={loan} summary={s} extensions={data.extensions} perms={perms} onChanged={reload} />

      <Card>
        <CardHeader title="Loan extension history" description="Implemented extensions only. The replaced schedule stays viewable above." />
        {!extensionHistory.length ? <Empty title="No extensions implemented" /> : (
          <TableWrap>
            <T className="min-w-[860px]">
              <thead><tr><Th>Extension date</Th><Th>Previous tenure</Th><Th>Revised tenure</Th><Th>Previous EMI</Th><Th>Revised EMI</Th><Th>Reason</Th><Th>Status</Th><Th>Approved by</Th></tr></thead>
              <tbody>
                {extensionHistory.map((h) => (
                  <Tr key={h.id}>
                    <Td>{fmtDate(h.extensionDate as string)}</Td><Td>{String(h.previousTenureMonths)} mo</Td><Td>{String(h.revisedTenureMonths)} mo</Td>
                    <Td>{formatMinor(h.previousEmiMinor as number)}</Td><Td>{formatMinor(h.revisedEmiMinor as number)}</Td>
                    <Td className="max-w-56 truncate" title={String(h.reason ?? "")}>{String(h.reason ?? "")}</Td>
                    <Td><Badge tone="green">{String(h.approvalStatus)}</Badge></Td><Td>{(h.approvedByName as string) ?? "—"}</Td>
                  </Tr>
                ))}
              </tbody>
            </T>
          </TableWrap>
        )}
      </Card>
    </div>
  );
}
