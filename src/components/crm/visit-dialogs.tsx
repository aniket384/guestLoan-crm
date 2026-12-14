"use client";
import { useEffect, useState } from "react";
import { Camera, ExternalLink, LocateFixed, MapPin } from "lucide-react";
import { Modal } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/label";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/states";
import { api, act, ApiClientError } from "@/lib/api-client";
import { fmtDateTime } from "@/lib/dates";
import { VISIT_TYPES } from "@/lib/constants";
import type { VisitView } from "@/lib/services/visits";
import { InquiryPicker, type PickedInquiry } from "./inquiry-picker";
import { useFetch } from "./use-fetch";

export const visitStatusLabel: Record<string, string> = { ASSIGNED: "Assigned", VISITED: "Visited", NOT_AVAILABLE: "Not available", CANCELLED: "Cancelled" };
export function VisitStatusBadge({ status }: { status: string }) {
  const tone = status === "VISITED" ? "green" : status === "ASSIGNED" ? "blue" : status === "NOT_AVAILABLE" ? "orange" : "neutral";
  return <Badge tone={tone}>{visitStatusLabel[status] ?? status}</Badge>;
}

const toIso = (local: string) => (local ? new Date(local).toISOString() : undefined);
const nowLocal = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
export const osmLink = (lat: number, lng: number) => `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}`;

type Agent = { uid: string; name: string };

export function AssignVisitDialog({ open, inquiry, onClose, onDone, canListAgents }: {
  open: boolean; inquiry?: PickedInquiry | null; onClose: () => void; onDone: () => void; canListAgents: boolean;
}) {
  return open ? <AssignForm key={inquiry?.id ?? "new"} inquiry={inquiry ?? null} onClose={onClose} onDone={onDone} canListAgents={canListAgents} /> : null;
}

function AssignForm({ inquiry, onClose, onDone, canListAgents }: { inquiry: PickedInquiry | null; onClose: () => void; onDone: () => void; canListAgents: boolean }) {
  const [picked, setPicked] = useState<PickedInquiry | null>(inquiry);
  const agents = useFetch<{ items: Agent[] }>(canListAgents ? "/api/directory" : null);
  const [agentId, setAgentId] = useState(inquiry?.assignedAgentId ?? "");
  const [when, setWhen] = useState("");
  const [remarks, setRemarks] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!picked) return setErr("Select a customer");
    if (!agentId) return setErr("Select the field agent");
    setBusy(true); setErr("");
    const ok = await act(() => api("/api/visits", { method: "POST", json: { inquiryId: picked.id, agentId, scheduledFor: toIso(when) ?? null, remarks } }), "Field visit assigned");
    setBusy(false);
    if (ok) { onDone(); onClose(); }
  }
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title="Assign field visit" description="Send a field agent to visit the customer at home or office">
      <form onSubmit={submit} className="space-y-4" noValidate>
        {err && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>}
        <Field label="Customer *">{inquiry ? <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm"><b>{inquiry.customerName}</b> · {inquiry.inquiryNo}</p> : <InquiryPicker value={picked} onChange={(i) => { setPicked(i); if (i?.assignedAgentId && !agentId) setAgentId(i.assignedAgentId); }} />}</Field>
        <Field label="Field agent *" hint={canListAgents ? undefined : "You can only assign visits to the inquiry's agent"}>
          {canListAgents ? (
            <Select value={agentId} onChange={(e) => setAgentId(e.target.value)}><option value="">Select agent</option>{agents.data?.items.map((a) => <option key={a.uid} value={a.uid}>{a.name}</option>)}</Select>
          ) : <Select value={agentId} onChange={(e) => setAgentId(e.target.value)}><option value="">Select agent</option>{picked?.assignedAgentId && <option value={picked.assignedAgentId}>{picked.assignedAgentName}</option>}</Select>}
        </Field>
        <Field label="Scheduled for (optional)"><Input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} /></Field>
        <Field label="Instructions (optional)"><Textarea rows={2} value={remarks} onChange={(e) => setRemarks(e.target.value)} /></Field>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={busy}>Assign visit</Button>
        </div>
      </form>
    </Modal>
  );
}

export function RecordVisitDialog({ visit, onClose, onDone }: { visit: VisitView | null; onClose: () => void; onDone: () => void }) {
  return visit ? <RecordForm key={visit.id} visit={visit} onClose={onClose} onDone={onDone} /> : null;
}

function RecordForm({ visit, onClose, onDone }: { visit: VisitView; onClose: () => void; onDone: () => void }) {
  const [v, setV] = useState({ visitAt: nowLocal(), status: "VISITED", visitType: "", remarks: "", address: "" });
  const [coords, setCoords] = useState<{ latitude: number; longitude: number; accuracyM: number | null } | null>(null);
  const [geo, setGeo] = useState<{ state: "idle" | "asking" | "ok" | "error"; msg: string }>({ state: "idle", msg: "" });
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setV((s) => ({ ...s, [k]: e.target.value }));

  /** Only runs on an explicit click. Never called on mount. */
  function useMyLocation() {
    if (typeof navigator === "undefined" || !navigator.geolocation) return setGeo({ state: "error", msg: "This device cannot share its location. Enter the address manually." });
    setGeo({ state: "asking", msg: "Waiting for location permission…" });
    navigator.geolocation.getCurrentPosition(
      (p) => { setCoords({ latitude: p.coords.latitude, longitude: p.coords.longitude, accuracyM: Number.isFinite(p.coords.accuracy) ? Math.round(p.coords.accuracy) : null }); setGeo({ state: "ok", msg: "Location captured." }); },
      (e) => { setCoords(null); setGeo({ state: "error", msg: e.code === e.PERMISSION_DENIED ? "Location permission was denied. Enter the address manually instead." : "Could not get your location. Enter the address manually instead." }); },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    if (files.length > 5) return setErr("Attach at most 5 photos");
    if (v.status === "VISITED" && !v.visitType) return setErr("Select Home or Office");
    if (v.status === "VISITED" && !coords && v.address.trim().length < 5) return setErr("Share your location or enter the visit address");
    setBusy(true);
    try {
      const location = coords || v.address.trim() ? { ...(coords ?? {}), address: v.address.trim() } : null;
      await api(`/api/visits/${visit.id}/record`, { method: "POST", json: { visitAt: toIso(v.visitAt), status: v.status, visitType: v.visitType || null, remarks: v.remarks, location } });
      let failed = 0;
      for (const f of files) {
        const fd = new FormData();
        fd.set("file", f);
        try { await api(`/api/visits/${visit.id}/photos`, { method: "POST", body: fd }); } catch { failed++; }
      }
      const { toast } = await import("@/components/ui/toast");
      toast.success("Visit recorded");
      if (failed) toast.error(`${failed} photo(s) could not be uploaded. Add them from the visit details.`);
      onDone(); onClose();
    } catch (x) {
      setErr(x instanceof ApiClientError ? x.message : "Failed to record visit");
    } finally { setBusy(false); }
  }

  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title="Record visit" description={`${visit.customerName} · ${visit.loanNo}`} wide>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {err && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Visit date and time *"><Input type="datetime-local" value={v.visitAt} max={nowLocal()} onChange={set("visitAt")} /></Field>
          <Field label="Outcome *"><Select value={v.status} onChange={set("status")}><option value="VISITED">Visited</option><option value="NOT_AVAILABLE">Customer not available</option></Select></Field>
          <Field label={`Visited at${v.status === "VISITED" ? " *" : ""}`}><Select value={v.visitType} onChange={set("visitType")}><option value="">Select</option>{VISIT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}</Select></Field>
          <Field label="Photos (house / person, max 5)" hint="JPG, PNG or WEBP up to 10 MB each">
            <Input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" multiple onChange={(e) => setFiles(Array.from(e.target.files ?? []))} />
          </Field>
        </div>
        <div className="space-y-2 rounded-lg border border-slate-200 p-3">
          <p className="flex items-center gap-1.5 text-sm font-medium text-slate-700"><MapPin className="h-4 w-4" /> Location of home / office</p>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={useMyLocation} loading={geo.state === "asking"}><LocateFixed className="h-3.5 w-3.5" /> Use my current location</Button>
            {coords && <span className="text-xs text-slate-600">{coords.latitude.toFixed(5)}, {coords.longitude.toFixed(5)}{coords.accuracyM != null ? ` (±${coords.accuracyM} m)` : ""}</span>}
          </div>
          {geo.msg && <p role={geo.state === "error" ? "alert" : "status"} className={geo.state === "error" ? "text-xs text-amber-700" : "text-xs text-slate-600"}>{geo.msg}</p>}
          <Field label={coords ? "Address (optional)" : "Address *"} hint="Needed when location sharing is not available"><Textarea rows={2} value={v.address} onChange={set("address")} /></Field>
        </div>
        <Field label="Remarks"><Textarea rows={2} value={v.remarks} onChange={set("remarks")} /></Field>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={busy}>Save visit</Button>
        </div>
      </form>
    </Modal>
  );
}

function Photo({ visitId, index, name }: { visitId: string; index: number; name: string }) {
  const [src, setSrc] = useState("");
  const [bad, setBad] = useState(false);
  useEffect(() => {
    let url = "";
    let cancelled = false;
    fetch(`/api/visits/${visitId}/photos/${index}`).then((r) => (r.ok ? r.blob() : Promise.reject(new Error("failed")))).then((b) => {
      if (cancelled) return;
      url = URL.createObjectURL(b);
      setSrc(url);
    }).catch(() => !cancelled && setBad(true));
    return () => { cancelled = true; if (url) URL.revokeObjectURL(url); };
  }, [visitId, index]);
  if (bad) return <div className="flex h-32 items-center justify-center rounded-lg bg-slate-100 text-xs text-slate-500">Photo unavailable</div>;
  if (!src) return <Skeleton className="h-32 w-full" />;
  // eslint-disable-next-line @next/next/no-img-element
  return <a href={src} target="_blank" rel="noopener noreferrer" title={name}><img src={src} alt={`Visit photo ${index + 1}`} className="h-32 w-full rounded-lg object-cover ring-1 ring-slate-200" /></a>;
}

export function VisitDetailDialog({ visitId, onClose, canRecord, canAssign, onChanged }: {
  visitId: string | null; onClose: () => void; canRecord: boolean; canAssign: boolean; onChanged: () => void;
}) {
  const { data: v, loading, error, reload } = useFetch<VisitView>(visitId ? `/api/visits/${visitId}` : null);
  const [rec, setRec] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!visitId) return null;
  const changed = () => { reload(); onChanged(); };
  async function addPhoto(f: File | undefined) {
    if (!f) return;
    setBusy(true);
    const fd = new FormData();
    fd.set("file", f);
    await act(() => api(`/api/visits/${visitId}/photos`, { method: "POST", body: fd }), "Photo added");
    setBusy(false);
    changed();
  }
  async function cancelVisit() {
    const reason = window.prompt("Reason for cancelling this visit?");
    if (!reason || reason.trim().length < 3) return;
    if (await act(() => api(`/api/visits/${visitId}`, { method: "PATCH", json: { action: "cancel", reason: reason.trim() } }), "Visit cancelled")) changed();
  }
  const open = v && (v.status === "ASSIGNED" || v.status === "NOT_AVAILABLE");
  return (
    <>
      <Modal open onOpenChange={(o) => !o && onClose()} title="Field visit" description={v ? `${v.customerName} · ${v.loanNo}` : "Loading"} wide>
        {loading && !v ? <Skeleton className="h-40 w-full" /> : error ? <p role="alert" className="text-sm text-red-600">{error}</p> : v && (
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap items-center gap-2"><VisitStatusBadge status={v.status} />{v.visitType && <Badge tone="indigo">{v.visitType}</Badge>}</div>
            <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
              <div><dt className="text-xs text-slate-500">Field agent</dt><dd>{v.assignedAgentName ?? "—"}</dd></div>
              <div><dt className="text-xs text-slate-500">Customer</dt><dd>{v.customerName}</dd></div>
              <div><dt className="text-xs text-slate-500">Loan account / inquiry no.</dt><dd>{v.loanNo}</dd></div>
              <div><dt className="text-xs text-slate-500">Scheduled for</dt><dd>{fmtDateTime(v.scheduledFor)}</dd></div>
              <div><dt className="text-xs text-slate-500">Visit date and time</dt><dd>{fmtDateTime(v.visitAt)}</dd></div>
              <div><dt className="text-xs text-slate-500">Remarks</dt><dd className="whitespace-pre-wrap">{v.remarks || "—"}</dd></div>
            </dl>
            <div>
              <p className="mb-1 text-xs text-slate-500">Location</p>
              {v.location ? (
                <div className="space-y-1">
                  {v.location.address && <p className="whitespace-pre-wrap">{v.location.address}</p>}
                  {v.location.latitude != null && v.location.longitude != null && (
                    <p className="text-slate-600">{v.location.latitude.toFixed(5)}, {v.location.longitude.toFixed(5)}{v.location.accuracyM != null ? ` (±${v.location.accuracyM} m)` : ""} ·{" "}
                      <a className="inline-flex items-center gap-1 text-indigo-700 hover:underline" href={osmLink(v.location.latitude, v.location.longitude)} target="_blank" rel="noopener noreferrer">Open in OpenStreetMap <ExternalLink className="h-3 w-3" /></a></p>
                  )}
                  <p className="text-xs text-slate-500">{v.location.source === "gps" ? "Captured from the device GPS" : "Entered manually"}</p>
                </div>
              ) : <p className="text-slate-500">Not recorded yet</p>}
            </div>
            <div>
              <div className="mb-2 flex items-center justify-between"><p className="text-xs text-slate-500">Photos ({v.photoCount}/5)</p>
                {canRecord && v.status !== "CANCELLED" && v.photoCount < 5 && (
                  <label className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-indigo-700 hover:underline"><Camera className="h-3.5 w-3.5" /> {busy ? "Uploading…" : "Add photo"}
                    <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="sr-only" disabled={busy} onChange={(e) => { void addPhoto(e.target.files?.[0]); e.target.value = ""; }} /></label>
                )}
              </div>
              {v.photos.length ? <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{v.photos.map((p) => <Photo key={p.index} visitId={v.id} index={p.index} name={p.name} />)}</div> : <p className="text-slate-500">No photos</p>}
            </div>
            <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3">
              {canRecord && open && <Button onClick={() => setRec(true)}>Record visit</Button>}
              {canAssign && open && <Button variant="destructive" onClick={cancelVisit}>Cancel visit</Button>}
              <Button variant="secondary" onClick={onClose}>Close</Button>
            </div>
          </div>
        )}
      </Modal>
      <RecordVisitDialog visit={rec ? v : null} onClose={() => setRec(false)} onDone={changed} />
    </>
  );
}

