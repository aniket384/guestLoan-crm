"use client";
import { useState } from "react";
import { Modal } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/label";
import { Input, Select, Textarea } from "@/components/ui/input";
import { api, act } from "@/lib/api-client";
import { InquiryPicker, type PickedInquiry } from "./inquiry-picker";
import { useFetch } from "./use-fetch";

type Settings = { callStatuses: string[]; callFeedback: string[] };
const nowLocal = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };

/** Log a call (new) or complete a follow-up (appends a new call that closes the old follow-up). */
export function LogCallDialog({ open, inquiry, completeFollowUpOf, onClose, onDone }: {
  open: boolean; inquiry?: PickedInquiry | null; completeFollowUpOf?: { id: string; customerName: string } | null; onClose: () => void; onDone: () => void;
}) {
  return open ? <Form key={`${inquiry?.id ?? "new"}-${completeFollowUpOf?.id ?? ""}`} inquiry={inquiry ?? null} done={completeFollowUpOf ?? null} onClose={onClose} onDone={onDone} /> : null;
}

function Form({ inquiry, done, onClose, onDone }: { inquiry: PickedInquiry | null; done: { id: string; customerName: string } | null; onClose: () => void; onDone: () => void }) {
  const settings = useFetch<Settings>("/api/settings");
  const [picked, setPicked] = useState<PickedInquiry | null>(inquiry);
  const [v, setV] = useState({ callAt: nowLocal(), callStatus: "", feedback: "", followUpDate: "", remarks: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setV((s) => ({ ...s, [k]: e.target.value }));
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    if (!done && !picked) return setErr("Select a customer");
    if (!v.callStatus) return setErr("Select the call status");
    setBusy(true);
    const body = { callStatus: v.callStatus, feedback: v.feedback, followUpDate: v.followUpDate || null, remarks: v.remarks };
    const ok = await act(
      () => done
        ? api(`/api/calls/${done.id}/complete-follow-up`, { method: "POST", json: body })
        : api("/api/calls", { method: "POST", json: { ...body, inquiryId: picked!.id, callAt: new Date(v.callAt).toISOString() } }),
      done ? "Follow-up completed" : "Call logged",
    );
    setBusy(false);
    if (ok) { onDone(); onClose(); }
  }
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title={done ? "Complete follow-up" : "Log collection call"} description={done ? `Log the follow-up call with ${done.customerName}` : "Record a call made to the customer"}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {err && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>}
        {!done && <Field label="Customer *">{inquiry ? <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm"><b>{inquiry.customerName}</b> · {inquiry.inquiryNo}</p> : <InquiryPicker value={picked} onChange={setPicked} />}</Field>}
        <div className="grid gap-4 sm:grid-cols-2">
          {!done && <Field label="Call date and time *"><Input type="datetime-local" value={v.callAt} max={nowLocal()} onChange={set("callAt")} /></Field>}
          <Field label="Call status *"><Select value={v.callStatus} onChange={set("callStatus")}><option value="">Select status</option>{settings.data?.callStatuses.map((s) => <option key={s}>{s}</option>)}</Select></Field>
          <Field label="Customer feedback"><Select value={v.feedback} onChange={set("feedback")}><option value="">None</option>{settings.data?.callFeedback.map((s) => <option key={s}>{s}</option>)}</Select></Field>
          <Field label="Next follow-up date"><Input type="date" value={v.followUpDate} onChange={set("followUpDate")} /></Field>
        </div>
        <Field label="Remarks"><Textarea rows={3} value={v.remarks} onChange={set("remarks")} /></Field>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={busy}>{done ? "Complete follow-up" : "Save call"}</Button>
        </div>
      </form>
    </Modal>
  );
}
