"use client";
import { useState } from "react";
import { Modal } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/label";
import { Input, Select, Textarea } from "@/components/ui/input";
import { api, act, ApiClientError } from "@/lib/api-client";
import { formatMinor, minorToInput } from "@/lib/money";
import { fmtDate } from "@/lib/dates";
import type { EmiView } from "@/lib/services/collections";
import { useFetch } from "./use-fetch";

type Settings = { paymentPlatforms: string[]; paymentModes: string[] };
const todayLocal = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

export function RecordPaymentDialog({ emi, onClose, onDone }: { emi: EmiView | null; onClose: () => void; onDone: () => void }) {
  return emi ? <PaymentForm key={emi.id} emi={emi} onClose={onClose} onDone={onDone} /> : null;
}

function PaymentForm({ emi, onClose, onDone }: { emi: EmiView; onClose: () => void; onDone: () => void }) {
  const settings = useFetch<Settings>("/api/settings");
  const [v, setV] = useState({ amount: minorToInput(emi.availableMinor), collectedDate: todayLocal(), transactionId: "", platform: "", paymentMode: "", remarks: "" });
  const [payType, setPayType] = useState<"full" | "part">("full");
  const [proof, setProof] = useState<File | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setV((s) => ({ ...s, [k]: e.target.value }));
  // Live preview only: the server re-checks everything and nothing counts until an admin verifies the payment.
  const entered = Math.round(Number(v.amount.replace(/,/g, "")) * 100);
  const validEntered = Number.isFinite(entered) && entered > 0;
  const remainingAfter = validEntered ? emi.outstandingMinor - emi.pendingAmountMinor - entered : null;
  const loanRef = emi.loanNo ?? emi.inquiryNo ?? "—";
  function choosePayType(t: "full" | "part") {
    setPayType(t);
    setV((s) => ({ ...s, amount: t === "full" ? minorToInput(emi.availableMinor) : "" }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (payType === "part" && !(validEntered && entered < emi.availableMinor)) {
      setErr(`A part payment must be more than zero and less than the remaining ${formatMinor(emi.availableMinor)}.`);
      return;
    }
    setBusy(true); setErr("");
    try {
      const rec = await api<{ id: string }>("/api/collections", { method: "POST", json: { emiId: emi.id, ...v } });
      const { toast } = await import("@/components/ui/toast");
      if (proof) {
        try {
          const fd = new FormData();
          fd.set("file", proof);
          await api(`/api/payments/${rec.id}/proof`, { method: "POST", body: fd });
        } catch (x) {
          toast.error(`Payment recorded, but the proof upload failed: ${x instanceof Error ? x.message : "error"}`);
          onDone(); onClose();
          return;
        }
      }
      toast.success("Payment recorded and sent for verification");
      onDone(); onClose();
    } catch (x) {
      setErr(x instanceof ApiClientError ? x.message : "Failed to record collection");
    } finally { setBusy(false); }
  }
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} wide title="Record payment" description="Payments are counted only after an authorised user verifies them. Part payments are allowed.">
      <form onSubmit={submit} className="space-y-4" noValidate>
        {err && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>}
        <dl data-testid="payment-summary" className="grid gap-x-4 gap-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm sm:grid-cols-3">
          <div><dt className="text-xs text-slate-500">Customer</dt><dd className="font-medium text-slate-900">{emi.customerName}</dd></div>
          <div><dt className="text-xs text-slate-500">Loan account number</dt><dd className="font-medium text-slate-900">{loanRef}</dd></div>
          <div><dt className="text-xs text-slate-500">EMI number · due date</dt><dd className="font-medium text-slate-900">#{emi.installmentNo} · {fmtDate(emi.dueDate)}</dd></div>
          <div><dt className="text-xs text-slate-500">EMI due amount</dt><dd className="font-medium text-slate-900">{formatMinor(emi.amountMinor)}</dd></div>
          <div><dt className="text-xs text-slate-500">Previously paid (verified)</dt><dd className="font-medium text-emerald-700">{formatMinor(emi.paidMinor)}</dd></div>
          <div><dt className="text-xs text-slate-500">Awaiting verification</dt><dd className="font-medium text-amber-700">{formatMinor(emi.pendingAmountMinor)}</dd></div>
          <div><dt className="text-xs text-slate-500">Collection agent</dt><dd className="font-medium text-slate-900">{emi.assignedAgentName ?? "Unassigned"}</dd></div>
          <div className="sm:col-span-2"><dt className="text-xs text-slate-500">Remaining after this payment</dt><dd data-testid="remaining-after" className="font-semibold text-slate-900">{remainingAfter === null ? "—" : remainingAfter < 0 ? "Amount is more than the balance" : formatMinor(remainingAfter)}</dd></div>
        </dl>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-slate-700">Payment type *</legend>
          <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Payment type">
            {([["full", "Full payment", `Pays the remaining ${formatMinor(emi.availableMinor)}`], ["part", "Part paid", "Customer pays only a portion of the EMI"]] as const).map(([val, label, hint]) => (
              <label key={val} className={`flex cursor-pointer items-start gap-2 rounded-lg border p-3 text-sm ${payType === val ? "border-indigo-600 bg-indigo-50" : "border-slate-200"}`}>
                <input type="radio" name="payType" value={val} checked={payType === val} onChange={() => choosePayType(val)} className="mt-1 h-4 w-4 accent-indigo-700" />
                <span><span className="block font-medium text-slate-900">{label}</span><span className="block text-xs text-slate-500">{hint}</span></span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Current payment amount (₹) *" hint={payType === "full" ? "Locked to the remaining balance. Choose Part paid to enter a smaller amount." : `Less than ${formatMinor(emi.availableMinor)}. The EMI stays Part paid until the rest is verified.`}><Input inputMode="decimal" value={v.amount} onChange={set("amount")} readOnly={payType === "full"} required /></Field>
          <Field label="Payment date *"><Input type="date" value={v.collectedDate} max={todayLocal()} onChange={set("collectedDate")} required /></Field>
          <Field label="Payment method *">
            <Select value={v.paymentMode} onChange={set("paymentMode")} required><option value="">Select method</option>{settings.data?.paymentModes.map((m) => <option key={m}>{m}</option>)}</Select>
          </Field>
          <Field label="Payment platform *" hint="Platform name, e.g. PhonePe, GPay, HDFC NetBanking">
            <Input list="platforms" value={v.platform} onChange={set("platform")} required />
            <datalist id="platforms">{settings.data?.paymentPlatforms.map((p) => <option key={p} value={p} />)}</datalist>
          </Field>
          <Field label={`Transaction ID / UTR${v.paymentMode && v.paymentMode.toLowerCase() !== "cash" ? " *" : ""}`} className="sm:col-span-2"><Input value={v.transactionId} onChange={set("transactionId")} autoComplete="off" /></Field>
          <Field label="Payment proof (optional)" hint="PDF, JPG, PNG or WEBP up to 10 MB. Stored privately." className="sm:col-span-2">
            <Input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" data-testid="payment-proof" onChange={(e) => setProof(e.target.files?.[0] ?? null)} />
          </Field>
          <Field label="Remarks" className="sm:col-span-2"><Textarea rows={2} value={v.remarks} onChange={set("remarks")} /></Field>
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="success" loading={busy}>Submit for verification</Button>
        </div>
      </form>
    </Modal>
  );
}

/** Record a Promise to Pay. It never reduces the balance. */
export function PtpDialog({ emi, onClose, onDone }: { emi: EmiView | null; onClose: () => void; onDone: () => void }) {
  return emi ? <PtpForm key={emi.id} emi={emi} onClose={onClose} onDone={onDone} /> : null;
}
function PtpForm({ emi, onClose, onDone }: { emi: EmiView; onClose: () => void; onDone: () => void }) {
  const [v, setV] = useState({ ptpDate: "", promisedAmount: minorToInput(emi.availableMinor || emi.outstandingMinor), remarks: "" });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr("");
    try {
      await api("/api/ptp", { method: "POST", json: { emiId: emi.id, ...v } });
      const { toast } = await import("@/components/ui/toast");
      toast.success("Promise to pay recorded");
      onDone(); onClose();
    } catch (x) { setErr(x instanceof ApiClientError ? x.message : "Failed to record promise"); } finally { setBusy(false); }
  }
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title="Record promise to pay" description={`${emi.customerName} · EMI #${emi.installmentNo} · Outstanding ${formatMinor(emi.outstandingMinor)}. A promise is not a payment and does not change the balance.`}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {err && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>}
        {emi.ptpActive && <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">There is already a promise for {fmtDate(emi.activePtp?.date)}. A new promise replaces it.</p>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Promise date *"><Input type="date" value={v.ptpDate} min={todayLocal()} onChange={(e) => setV({ ...v, ptpDate: e.target.value })} required /></Field>
          <Field label="Promised amount (₹) *"><Input inputMode="decimal" value={v.promisedAmount} onChange={(e) => setV({ ...v, promisedAmount: e.target.value })} required /></Field>
          <Field label="Remarks" className="sm:col-span-2"><Textarea rows={2} value={v.remarks} onChange={(e) => setV({ ...v, remarks: e.target.value })} /></Field>
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={busy}>Save promise</Button>
        </div>
      </form>
    </Modal>
  );
}

export function AddEmiDialog({ open, inquiryId, onClose, onDone }: { open: boolean; inquiryId: string; onClose: () => void; onDone: () => void }) {
  const [v, setV] = useState({ dueDate: "", amount: "", count: "1" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr("");
    try {
      await api("/api/emis", { method: "POST", json: { inquiryId, dueDate: v.dueDate, amount: v.amount, count: Number(v.count) || 1 } });
      const { toast } = await import("@/components/ui/toast");
      toast.success("EMI record(s) added");
      setV({ dueDate: "", amount: "", count: "1" });
      onDone(); onClose();
    } catch (x) { setErr(x instanceof Error ? x.message : "Failed"); } finally { setBusy(false); }
  }
  return (
    <Modal open={open} onOpenChange={(o) => !o && onClose()} title="Add EMI schedule" description="Creates monthly EMI records starting from the first due date.">
      <form onSubmit={submit} className="space-y-4" noValidate>
        {err && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>}
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="First EMI date *"><Input type="date" value={v.dueDate} onChange={(e) => setV({ ...v, dueDate: e.target.value })} required /></Field>
          <Field label="EMI amount (₹) *"><Input inputMode="decimal" value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })} required /></Field>
          <Field label="Installments"><Input type="number" min={1} max={60} value={v.count} onChange={(e) => setV({ ...v, count: e.target.value })} /></Field>
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={busy}>Add EMI</Button>
        </div>
      </form>
    </Modal>
  );
}

/** Manual EMIs with no payments (verified or pending) can be corrected or removed. Loan schedule rows are managed from the loan. */
export const canEditEmi = (e: Pick<EmiView, "loanId" | "superseded" | "open" | "paidMinor" | "pendingAmountMinor">) =>
  !e.loanId && !e.superseded && e.open && e.paidMinor === 0 && !e.pendingAmountMinor;

export function EditEmiDialog({ emi, onClose, onDone }: { emi: EmiView | null; onClose: () => void; onDone: () => void }) {
  return emi ? <EditEmiForm key={emi.id} emi={emi} onClose={onClose} onDone={onDone} /> : null;
}
function EditEmiForm({ emi, onClose, onDone }: { emi: EmiView; onClose: () => void; onDone: () => void }) {
  const [v, setV] = useState({ dueDate: emi.dueDate, amount: minorToInput(emi.amountMinor), installmentNo: String(emi.installmentNo) });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr("");
    try {
      await api(`/api/emis/${emi.id}`, { method: "PATCH", json: { dueDate: v.dueDate, amount: v.amount, installmentNo: Number(v.installmentNo) } });
      const { toast } = await import("@/components/ui/toast");
      toast.success("EMI corrected");
      onDone(); onClose();
    } catch (x) { setErr(x instanceof Error ? x.message : "Failed"); } finally { setBusy(false); }
  }
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title={`Correct EMI #${emi.installmentNo}`} description="Only EMIs with no payments can be corrected. Every change is recorded in the audit log.">
      <form onSubmit={submit} className="space-y-4" noValidate>
        {err && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>}
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="EMI number"><Input type="number" min={1} max={600} value={v.installmentNo} onChange={(e) => setV({ ...v, installmentNo: e.target.value })} required /></Field>
          <Field label="Due date *"><Input type="date" value={v.dueDate} onChange={(e) => setV({ ...v, dueDate: e.target.value })} required /></Field>
          <Field label="EMI amount (₹) *"><Input inputMode="decimal" value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })} required /></Field>
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={busy}>Save correction</Button>
        </div>
      </form>
    </Modal>
  );
}

export { act };
