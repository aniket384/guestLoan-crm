"use client";
import { useRef, useState } from "react";
import { CheckCircle2, Download, Eye, RefreshCcw, Trash2, Upload, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Modal } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/input";
import { api, act } from "@/lib/api-client";
import { fmtDateTime } from "@/lib/dates";
import type { ChecklistRow } from "@/lib/services/documents";

export type ChecklistData = { rows: ChecklistRow[]; summary: { required: number; verified: number; pending: number; missing: number; completion: number } };
type Perms = { upload: boolean; verify: boolean; download: boolean; view: boolean };

export function Checklist({ inquiryId, data, perms, onChanged }: { inquiryId: string; data: ChecklistData; perms: Perms; onChanged: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [target, setTarget] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [review, setReview] = useState<{ key: string; label: string; action: "reject" | "request_reupload" } | null>(null);
  const [reason, setReason] = useState("");
  const groups = [...new Set(data.rows.map((r) => r.group))];
  const s = data.summary;

  async function upload(files: FileList | null) {
    if (!files?.length || !target) return;
    setBusy(target);
    for (const f of Array.from(files)) {
      const fd = new FormData();
      fd.append("file", f);
      const ok = await act(() => api(`/api/inquiries/${inquiryId}/documents/${target}`, { method: "POST", body: fd }), `${f.name} uploaded`);
      if (!ok) break;
    }
    setBusy(null); setTarget(null);
    if (fileRef.current) fileRef.current.value = "";
    onChanged();
  }
  async function verify(key: string) {
    setBusy(key);
    await act(() => api(`/api/inquiries/${inquiryId}/documents/${key}`, { method: "PATCH", json: { action: "verify" } }), "Marked as verified");
    setBusy(null); onChanged();
  }
  async function submitReview() {
    if (!review) return;
    const ok = await act(() => api(`/api/inquiries/${inquiryId}/documents/${review.key}`, { method: "PATCH", json: { action: review.action, reason } }), review.action === "reject" ? "Document rejected" : "Re-upload requested");
    if (ok) { setReview(null); setReason(""); onChanged(); }
  }
  async function remove(key: string, index: number) {
    if (!confirm("Remove this file?")) return;
    await act(() => api(`/api/inquiries/${inquiryId}/documents/${key}?index=${index}`, { method: "DELETE" }), "File removed");
    onChanged();
  }
  const fileUrl = (key: string, i: number, dl: boolean) => `/api/documents/file?inquiryId=${inquiryId}&itemKey=${key}&index=${i}${dl ? "&download=1" : ""}`;

  return (
    <div>
      <div className="border-b border-slate-100 px-4 py-4 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="font-medium text-slate-900">Completion: {s.completion}%</span>
          <span className="text-xs text-slate-500">{s.verified}/{s.required} verified · {s.pending} pending verification · {s.missing} missing</span>
        </div>
        <Progress value={s.completion} className="mt-2" />
      </div>
      <input ref={fileRef} type="file" hidden multiple accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(e) => upload(e.target.files)} data-testid="file-input" />
      {groups.map((g) => (
        <div key={g}>
          <p className="bg-slate-50 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500 sm:px-5">{g}</p>
          <ul className="divide-y divide-slate-100">
            {data.rows.filter((r) => r.group === g).map((r) => (
              <li key={r.key} className="px-4 py-3 sm:px-5" data-testid={`doc-${r.key}`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900">{r.label}{!r.required && <span className="ml-2 text-xs font-normal text-slate-400">optional</span>}</p>
                    {r.help && <p className="text-xs text-slate-500">{r.help}</p>}
                    {r.note && <p className="text-xs text-amber-700">{r.note}</p>}
                    {r.kind === "info" && <p className="mt-0.5 break-words text-sm text-slate-600">{r.value || <span className="text-slate-400">Not provided — edit customer details</span>}</p>}
                  </div>
                  <StatusBadge status={r.status} />
                </div>
                {r.files.length > 0 && (
                  <ul className="mt-2 space-y-1">
                    {r.files.map((f, i) => (
                      <li key={i} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-slate-50 px-2.5 py-1.5 text-xs text-slate-600">
                        <span className="min-w-0 flex-1 truncate">{f.name}</span>
                        {perms.view && <a className="flex items-center gap-1 text-indigo-700 hover:underline" href={fileUrl(r.key, i, false)} target="_blank" rel="noreferrer"><Eye className="h-3.5 w-3.5" />View</a>}
                        {perms.download && <a className="flex items-center gap-1 text-indigo-700 hover:underline" href={fileUrl(r.key, i, true)}><Download className="h-3.5 w-3.5" />Download</a>}
                        {perms.upload && r.status !== "Verified" && <button onClick={() => remove(r.key, i)} aria-label={`Remove ${f.name}`} className="text-red-600"><Trash2 className="h-3.5 w-3.5" /></button>}
                      </li>
                    ))}
                  </ul>
                )}
                {r.rejectionReason && (r.status === "Rejected" || r.status === "Re-upload Required") && <p className="mt-2 rounded-md bg-red-50 px-2.5 py-1.5 text-xs text-red-700">Reason: {r.rejectionReason}</p>}
                {r.verifiedAt && <p className="mt-1 text-xs text-slate-400">{r.status === "Verified" ? "Verified" : "Reviewed"} by {r.verifiedByName} · {fmtDateTime(r.verifiedAt)}</p>}
                <div className="mt-2 flex flex-wrap gap-2">
                  {perms.upload && r.kind === "document" && r.status !== "Verified" && (
                    <Button size="sm" variant="secondary" loading={busy === r.key} onClick={() => { setTarget(r.key); setTimeout(() => fileRef.current?.click(), 0); }}>
                      <Upload className="h-3.5 w-3.5" /> {r.files.length ? (r.multi ? "Add file" : "Replace") : "Upload"}
                    </Button>
                  )}
                  {perms.verify && r.status !== "Not Uploaded" && r.status !== "Verified" && (
                    <>
                      <Button size="sm" variant="success" onClick={() => verify(r.key)} loading={busy === r.key}><CheckCircle2 className="h-3.5 w-3.5" /> Verify</Button>
                      <Button size="sm" variant="secondary" onClick={() => setReview({ key: r.key, label: r.label, action: "reject" })}><XCircle className="h-3.5 w-3.5 text-red-600" /> Reject</Button>
                      <Button size="sm" variant="secondary" onClick={() => setReview({ key: r.key, label: r.label, action: "request_reupload" })}><RefreshCcw className="h-3.5 w-3.5" /> Request re-upload</Button>
                    </>
                  )}
                  {perms.verify && r.status === "Verified" && (
                    <Button size="sm" variant="ghost" onClick={() => setReview({ key: r.key, label: r.label, action: "request_reupload" })}><RefreshCcw className="h-3.5 w-3.5" /> Request re-upload</Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <Modal open={!!review} onOpenChange={(o) => !o && setReview(null)} title={review?.action === "reject" ? "Reject document" : "Request re-upload"} description={review?.label}>
        <div className="space-y-4">
          <div><label htmlFor="reason" className="mb-1.5 block text-sm font-medium text-slate-700">Reason *</label><Textarea id="reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} /></div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={() => setReview(null)}>Cancel</Button>
            <Button variant="destructive" disabled={!reason.trim()} onClick={submitReview}>{review?.action === "reject" ? "Reject" : "Request re-upload"}</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
