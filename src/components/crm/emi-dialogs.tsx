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
  const [v, setV] = useState({ amount: minorToInput(emi.outstandingMinor), collectedDate: todayLocal(), transactionId: "", platform: "", paymentMode: "", remarks: "" });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setV((s) => ({ ...s, [k]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr("");
    try {
      await api("/api/collections", { method: "POST", json: { emiId: emi.id, ...v } });
      const { toast } = await import("@/components/ui/toast");
      toast.success("Collection recorded");
      onDone(); onClose();
    } catch (x) {
      setErr(x instanceof ApiClientError ? x.message : "Failed to record collection");
    } finally { setBusy(false); }
  }
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title="Record collection" description={`${emi.customerName} · EMI #${emi.installmentNo} due ${fmtDate(emi.dueDate)} · Outstanding ${formatMinor(emi.outstandingMinor)}`}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {err && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Amount collected (₹) *"><Input inputMode="decimal" value={v.amount} onChange={set("amount")} required /></Field>
          <Field label="Collection date *"><Input type="date" value={v.collectedDate} max={todayLocal()} onChange={set("collectedDate")} required /></Field>
          <Field label="Payment mode *">
            <Select value={v.paymentMode} onChange={set("paymentMode")} required><option value="">Select mode</option>{settings.data?.paymentModes.map((m) => <option key={m}>{m}</option>)}</Select>
          </Field>
          <Field label="Payment platform *" hint="Platform name, e.g. PhonePe, GPay, HDFC NetBanking">
            <Input list="platforms" value={v.platform} onChange={set("platform")} required />
            <datalist id="platforms">{settings.data?.paymentPlatforms.map((p) => <option key={p} value={p} />)}</datalist>
          </Field>
          <Field label={`Transaction ID${v.paymentMode && v.paymentMode.toLowerCase() !== "cash" ? " *" : ""}`} className="sm:col-span-2"><Input value={v.transactionId} onChange={set("transactionId")} autoComplete="off" /></Field>
          <Field label="Remarks" className="sm:col-span-2"><Textarea rows={2} value={v.remarks} onChange={set("remarks")} /></Field>
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="success" loading={busy}>Mark collection completed</Button>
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

export { act };
