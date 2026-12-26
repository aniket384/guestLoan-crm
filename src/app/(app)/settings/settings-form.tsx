"use client";
import { useState } from "react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/label";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/states";
import { useFetch } from "@/components/crm/use-fetch";
import { api, act } from "@/lib/api-client";
import type { Settings } from "@/lib/services/settings";

const lines = (s: string) => s.split("\n").map((x) => x.trim()).filter(Boolean);

export function SettingsForm() {
  const { data } = useFetch<Settings>("/api/settings");
  return data ? <SettingsEditor initial={data} /> : <Skeleton className="h-64 w-full" />;
}

function SettingsEditor({ initial }: { initial: Settings }) {
  const [s, setS] = useState<Settings>(initial);
  const [text, setText] = useState({ platforms: initial.paymentPlatforms.join("\n"), modes: initial.paymentModes.join("\n"), callStatuses: initial.callStatuses.join("\n"), callFeedback: initial.callFeedback.join("\n"), rejectionReasons: initial.rejectionReasons.join("\n") });
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS({ ...s, [k]: v });
  const setRules = (patch: Partial<Settings["loanRules"]>) => setS({ ...s, loanRules: { ...s.loanRules, ...patch } });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const payload = { ...s, paymentPlatforms: lines(text.platforms), paymentModes: lines(text.modes), callStatuses: lines(text.callStatuses), callFeedback: lines(text.callFeedback), rejectionReasons: lines(text.rejectionReasons) };
    const ok = await act(() => api("/api/settings", { method: "PUT", json: payload }), "Settings saved");
    setBusy(false);
    if (ok) window.location.reload();
  }
  return (
    <form onSubmit={save} className="space-y-4">
      <Card><CardHeader title="General" /><CardBody className="grid gap-4 sm:grid-cols-2">
        <Field label="Company name"><Input value={s.companyName} onChange={(e) => set("companyName", e.target.value)} /></Field>
        <Field label="Business timezone" hint="Used for EMI due / overdue calculation"><Input value={s.timezone} onChange={(e) => set("timezone", e.target.value)} /></Field>
      </CardBody></Card>
      <Card><CardHeader title="Payments & reminders" /><CardBody className="grid gap-4 sm:grid-cols-2">
        <Field label="Payment platforms (one per line)"><Textarea rows={4} value={text.platforms} onChange={(e) => setText({ ...text, platforms: e.target.value })} /></Field>
        <Field label="Payment modes (one per line)"><Textarea rows={4} value={text.modes} onChange={(e) => setText({ ...text, modes: e.target.value })} /></Field>
        <Field label="EMI reminder window (days before due)"><Input type="number" min={0} max={30} value={s.reminderDaysBefore} onChange={(e) => set("reminderDaysBefore", Number(e.target.value))} /></Field>
        <Field label="Fee update reminder window (days)"><Input type="number" min={0} max={60} value={s.feeReminderDays} onChange={(e) => set("feeReminderDays", Number(e.target.value))} /></Field>
      </CardBody></Card>
      <Card><CardHeader title="Collection calls & rejections" description="Configurable lists used by call logging and inquiry/application rejection" /><CardBody className="grid gap-4 sm:grid-cols-2">
        <Field label="Call statuses (one per line)"><Textarea rows={5} value={text.callStatuses} onChange={(e) => setText({ ...text, callStatuses: e.target.value })} /></Field>
        <Field label="Customer feedback options (one per line)"><Textarea rows={5} value={text.callFeedback} onChange={(e) => setText({ ...text, callFeedback: e.target.value })} /></Field>
        <Field label="Rejection reasons (one per line)"><Textarea rows={5} value={text.rejectionReasons} onChange={(e) => setText({ ...text, rejectionReasons: e.target.value })} /></Field>
      </CardBody></Card>
      <Card><CardHeader title="Loan pricing rules" description="Late fee, foreclosure and extension fee. Everything is OFF until you set a value; fees are shown as quotes and never change an EMI balance on their own." /><CardBody className="grid gap-4 sm:grid-cols-3">
        <Field label="Late fee type"><Select value={s.loanRules.lateFee.mode} onChange={(e) => setRules({ lateFee: { ...s.loanRules.lateFee, mode: e.target.value as Settings["loanRules"]["lateFee"]["mode"] } })}><option value="OFF">Off</option><option value="FLAT">Flat ₹ per overdue EMI</option><option value="PERCENT">% of overdue EMI</option></Select></Field>
        <Field label={s.loanRules.lateFee.mode === "PERCENT" ? "Late fee (%)" : "Late fee (₹)"}><Input type="number" min={0} step="any" value={s.loanRules.lateFee.value} onChange={(e) => setRules({ lateFee: { ...s.loanRules.lateFee, value: Number(e.target.value) } })} /></Field>
        <Field label="Grace days before late fee"><Input type="number" min={0} max={365} value={s.loanRules.lateFee.graceDays} onChange={(e) => setRules({ lateFee: { ...s.loanRules.lateFee, graceDays: Number(e.target.value) } })} /></Field>
        <Field label="Foreclosure charge (% of outstanding principal)"><Input type="number" min={0} max={100} step="any" value={s.loanRules.foreclosureChargePct} onChange={(e) => setRules({ foreclosureChargePct: Number(e.target.value) })} /></Field>
        <Field label="Extension fee type"><Select value={s.loanRules.extensionFee.mode} onChange={(e) => setRules({ extensionFee: { ...s.loanRules.extensionFee, mode: e.target.value as Settings["loanRules"]["extensionFee"]["mode"] } })}><option value="OFF">Off</option><option value="FLAT">Flat ₹</option><option value="PERCENT">% of outstanding</option></Select></Field>
        <Field label={s.loanRules.extensionFee.mode === "PERCENT" ? "Extension fee (%)" : "Extension fee (₹)"}><Input type="number" min={0} step="any" value={s.loanRules.extensionFee.value} onChange={(e) => setRules({ extensionFee: { ...s.loanRules.extensionFee, value: Number(e.target.value) } })} /></Field>
      </CardBody></Card>
      <div className="flex justify-end"><Button type="submit" loading={busy}>Save settings</Button></div>
    </form>
  );
}
