"use client";
import "@/lib/zod-config";
import { useEffect, useState } from "react";
import Link from "next/link";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Archive, ArchiveRestore, ArrowLeft, Banknote, Mail, MapPin, Pencil, Phone, Plus, UserCog, Briefcase, CalendarDays, IdCard, ShieldCheck, Trash2, Wallet } from "lucide-react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/badge";
import { InquiryStatusBadge } from "@/components/crm/inquiry-status-badge";
import { Modal } from "@/components/ui/dialog";
import { Field } from "@/components/ui/label";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/states";
import { CustomerFields, toCustomerPayload, type CustomerFormValues } from "@/components/crm/customer-fields";
import { Checklist, type ChecklistData } from "@/components/crm/checklist";
import { AddEmiDialog, canEditEmi, EditEmiDialog, RecordPaymentDialog } from "@/components/crm/emi-dialogs";
import { InquiryExtras } from "@/components/crm/inquiry-extras";
import type { XPerms } from "@/components/crm/sections/types";
import { useFetch } from "@/components/crm/use-fetch";
import { api, act } from "@/lib/api-client";
import { INQUIRY_STATUSES } from "@/lib/constants";
import { PAN_REGEX } from "@/lib/pan";
import { fmtDate, fmtDateTime } from "@/lib/dates";
import { formatMinor, minorToInput } from "@/lib/money";
import type { CustomerDoc, InquiryDoc } from "@/lib/types";
import type { EmiView } from "@/lib/services/collections";

type Detail = { inquiry: InquiryDoc; customer: (CustomerDoc & { panMasked: string; hasPan: boolean }) | null; history: { id: string; type: string; text: string; byName: string; at: string }[] };
type Perms = Record<string, boolean>;

const editSchema = z.object({
  name: z.string().trim().min(2, "Enter the customer name"),
  email: z.string().trim().email("Enter a valid email"),
  phone: z.string().trim().regex(/^[0-9+\-\s]{10,15}$/, "Enter a valid mobile number"),
  address: z.string().trim().min(5, "Enter the residential address"),
  salaryDate: z.string().optional().refine((v) => !v || (Number(v) >= 1 && Number(v) <= 31), "Enter 1–31"),
  loanRequirement: z.string().optional().refine((v) => !v || (/^\d+(\.\d{1,2})?$/.test(v.replace(/,/g, "")) && Number(v.replace(/,/g, "")) > 0), "Enter a positive amount"),
  monthlySalary: z.string().optional().refine((v) => !v || (/^\d+(\.\d{1,2})?$/.test(v.replace(/,/g, "")) && Number(v.replace(/,/g, "")) > 0), "Enter a positive amount"),
});
type EditValues = CustomerFormValues & { loanRequirement?: string; monthlySalary?: string };

function Row({ icon: Icon, label, children }: { icon: React.ComponentType<{ className?: string }>; label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3 py-2">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
      <div className="min-w-0"><p className="text-xs text-slate-500">{label}</p><div className="break-words text-sm text-slate-900">{children}</div></div>
    </div>
  );
}

export function InquiryDetail({ id, perms, xperms }: { id: string; perms: Perms; xperms: XPerms }) {
  const detail = useFetch<Detail>(`/api/inquiries/${id}`);
  const checklist = useFetch<ChecklistData>(perms.docView ? `/api/inquiries/${id}/checklist` : null);
  const emis = useFetch<{ items: EmiView[] }>(perms.colView ? `/api/emis?inquiryId=${id}` : null);
  const agents = useFetch<{ items: { uid: string; name: string }[] }>(perms.assign ? "/api/directory" : null);
  const [modal, setModal] = useState<null | "edit" | "assign" | "status" | "emi" | "kyc">(null);
  const [kyc, setKyc] = useState({ pan: "", officeAddress: "", residenceType: "" });
  const [kycErr, setKycErr] = useState("");
  const [kycBusy, setKycBusy] = useState(false);
  const [pay, setPay] = useState<EmiView | null>(null);
  const [editEmi, setEditEmi] = useState<EmiView | null>(null);
  const [remark, setRemark] = useState("");
  const [agentSel, setAgentSel] = useState("");
  const [statusSel, setStatusSel] = useState("");
  const [statusRemarks, setStatusRemarks] = useState("");

  const reloadAll = () => { detail.reload(); checklist.reload(); emis.reload(); };
  const d = detail.data;
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm<EditValues>({ resolver: zodResolver(editSchema) as never });
  useEffect(() => {
    if (d?.customer && modal === "edit") {
      const c = d.customer;
      reset({
        name: c.name, email: c.email, phone: c.phone, address: c.address, salaryDate: c.salaryDate ? String(c.salaryDate) : "",
        loanRequirement: d.inquiry.loanRequirementMinor ? minorToInput(d.inquiry.loanRequirementMinor) : "",
        monthlySalary: d.inquiry.monthlySalaryMinor ? minorToInput(d.inquiry.monthlySalaryMinor) : "",
      });
    }
  }, [d, modal, reset]);

  if (detail.error) return <Card><CardBody><p role="alert" className="text-sm text-red-600">{detail.error}</p><Button asChild variant="secondary" className="mt-3"><Link href="/inquiries">Back to inquiries</Link></Button></CardBody></Card>;
  if (!d) return <div className="space-y-4"><Skeleton className="h-10 w-1/2" /><Skeleton className="h-48 w-full" /><Skeleton className="h-64 w-full" /></div>;
  const { inquiry: inq, customer: c } = d;

  const statusOptions = INQUIRY_STATUSES.filter((s) => perms.appApprove || (s !== "Approved" && s !== "Completed"));

  async function saveCustomer(v: EditValues) {
    const payload = toCustomerPayload(v, true);
    const json: Record<string, unknown> = { customer: payload };
    if (v.loanRequirement?.trim()) json.loanRequirement = v.loanRequirement.replace(/,/g, "");
    if (v.monthlySalary?.trim()) json.monthlySalary = v.monthlySalary.replace(/,/g, "");
    const ok = await act(() => api(`/api/inquiries/${id}`, { method: "PATCH", json }), "Inquiry updated");
    if (ok) { setModal(null); reloadAll(); }
  }

  async function saveKyc() {
    const pan = kyc.pan.trim().toUpperCase();
    if (pan && !PAN_REGEX.test(pan)) { setKycErr("Invalid PAN format (e.g. ABCDE1234F)"); return; }
    setKycErr("");
    setKycBusy(true);
    const body: Record<string, string> = { officeAddress: kyc.officeAddress.trim() };
    if (pan) body.pan = pan;
    if (kyc.residenceType) body.residenceType = kyc.residenceType;
    const ok = await act(() => api(`/api/inquiries/${id}/kyc`, { method: "PATCH", json: body }), "KYC details updated");
    setKycBusy(false);
    if (ok) { setModal(null); reloadAll(); }
  }
  const canEditKyc = (perms.edit || perms.docUpload) && !inq.archived;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link href="/inquiries" className="mb-2 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900"><ArrowLeft className="h-4 w-4" /> Inquiries</Link>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{c?.name ?? inq.customerName}</h1>
            <InquiryStatusBadge status={inq.status} rejected={inq.rejected} reason={inq.rejection?.reason} showReason />
            {inq.archived && <StatusBadge status="Archived" />}
          </div>
          <p className="mt-1 text-sm text-slate-500">{inq.inquiryNo} · Created {fmtDate(inq.createdDate)} · Last updated {fmtDateTime(inq.updatedAt)}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {perms.edit && <Button variant="secondary" onClick={() => setModal("edit")}><Pencil className="h-4 w-4" /> Edit</Button>}
          {perms.appEdit && !inq.archived && !inq.rejected && <Button onClick={() => { setStatusSel(inq.status); setStatusRemarks(""); setModal("status"); }}>Update status</Button>}
          {perms.archive && (
            <Button variant="secondary" onClick={async () => {
              if (!confirm(inq.archived ? "Restore this inquiry?" : "Archive this inquiry? It will be hidden from lists.")) return;
              const ok = await act(() => api(`/api/inquiries/${id}/archive`, { method: inq.archived ? "DELETE" : "POST" }), inq.archived ? "Inquiry restored" : "Inquiry archived");
              if (ok) reloadAll();
            }}>{inq.archived ? <><ArchiveRestore className="h-4 w-4" /> Restore</> : <><Archive className="h-4 w-4" /> Archive</>}</Button>
          )}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="min-w-0 lg:col-span-2">
          <CardHeader title="Customer information" />
          <CardBody className="grid gap-x-6 sm:grid-cols-2">
            <Row icon={Mail} label="Email">{c?.email}</Row>
            <Row icon={Phone} label="Contact number">{c?.phone}</Row>
            <Row icon={Banknote} label="Loan requirement">{inq.loanRequirementMinor ? formatMinor(inq.loanRequirementMinor) : "—"}</Row>
            <Row icon={Wallet} label="Monthly salary">{inq.monthlySalaryMinor ? formatMinor(inq.monthlySalaryMinor) : "—"}</Row>
            <Row icon={CalendarDays} label="Salary date">{c?.salaryDate ? `Day ${c.salaryDate} of month` : "—"}</Row>
            <Row icon={MapPin} label="Residential address">{c?.address}</Row>
          </CardBody>
        </Card>
        <div className="space-y-4">
          <Card>
            <CardHeader title="KYC details" description="PAN, office address, residence type" action={canEditKyc ? <Button size="sm" variant="secondary" aria-label="Edit KYC details" onClick={() => { setKyc({ pan: "", officeAddress: c?.officeAddress ?? "", residenceType: c?.residenceType ?? "" }); setKycErr(""); setModal("kyc"); }}><ShieldCheck className="h-3.5 w-3.5" /> Edit</Button> : undefined} />
            <CardBody className="grid gap-x-6">
              <Row icon={IdCard} label="PAN">{c?.pan ?? c?.panMasked ?? "—"}</Row>
              <Row icon={Briefcase} label="Office address">{c?.officeAddress || "—"}</Row>
              <Row icon={MapPin} label="Residence type">{c?.residenceType ?? "—"}</Row>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Agent information" action={perms.assign && !inq.archived ? <Button size="sm" variant="secondary" onClick={() => { setAgentSel(inq.assignedAgentId ?? ""); setModal("assign"); }}><UserCog className="h-3.5 w-3.5" /> {inq.assignedAgentId ? "Reassign" : "Assign"}</Button> : undefined} />
            <CardBody>
              <p className="text-sm font-medium text-slate-900">{inq.assignedAgentName ?? "Unassigned"}</p>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Inquiry status" />
            <CardBody>
              <StatusBadge status={inq.status} />
              <p className="mt-2 text-xs text-slate-500">Application status mirrors the inquiry status.</p>
              {inq.remarks && <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">{inq.remarks}</p>}
            </CardBody>
          </Card>
        </div>
      </div>

      {perms.docView && (
        <Card>
          <CardHeader title="Document checklist" description="Documents and information required for this application" />
          {checklist.data ? (
            <Checklist inquiryId={id} data={checklist.data} onChanged={reloadAll} perms={{ upload: perms.docUpload, verify: perms.docVerify, download: perms.docDownload, view: perms.docView }} />
          ) : <div className="space-y-3 p-5"><Skeleton className="h-6 w-full" /><Skeleton className="h-6 w-full" /></div>}
        </Card>
      )}

      {perms.colView && (
        <Card>
          <CardHeader title="EMI schedule" description="Linked EMI records and payments" action={perms.manageEmi && !inq.archived && !emis.data?.items.some((e) => e.loanId) ? <Button size="sm" onClick={() => setModal("emi")}><Plus className="h-3.5 w-3.5" /> Add EMI</Button> : undefined} />
          {!emis.data?.items.length ? <p className="px-5 py-8 text-center text-sm text-slate-500">No EMI records for this inquiry.</p> : (
            <ul className="divide-y divide-slate-100">
              {emis.data.items.map((e) => (
                <li key={e.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
                  <div className="min-w-0"><p className="text-sm font-medium text-slate-900">{e.loanNo ? `${e.loanNo} · ` : ""}EMI #{e.installmentNo} · {formatMinor(e.amountMinor)}</p><p className="text-xs text-slate-500">Due {fmtDate(e.dueDate)} · Paid {formatMinor(e.paidMinor)}{e.overdueDays ? ` · ${e.overdueDays} days overdue` : ""}{(e as { lateFeeMinor?: number }).lateFeeMinor ? ` · Late fee ${formatMinor((e as { lateFeeMinor?: number }).lateFeeMinor!)}` : ""}</p></div>
                  <div className="flex items-center gap-2"><StatusBadge status={e.collectionStatus} />{perms.manageEmi && !inq.archived && canEditEmi(e) && <><Button size="sm" variant="secondary" onClick={() => setEditEmi(e)}>Edit</Button><Button size="sm" variant="ghost" aria-label={`Delete EMI #${e.installmentNo}`} onClick={async () => { if (!confirm(`Delete EMI #${e.installmentNo}?`)) return; const ok = await act(() => api(`/api/emis/${e.id}`, { method: "DELETE" }), "EMI deleted"); if (ok) reloadAll(); }}><Trash2 className="h-4 w-4 text-red-600" /></Button></>}{perms.recordPayment && e.open && <Button size="sm" variant="success" onClick={() => setPay(e)}>Record payment</Button>}</div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      <InquiryExtras inquiryId={id} xperms={xperms} archived={inq.archived} />

      <Card>
        <CardHeader title="Activity history" />
        {perms.edit && (
          <form className="flex flex-col gap-2 border-b border-slate-100 p-4 sm:flex-row sm:px-5" onSubmit={async (e) => {
            e.preventDefault();
            if (!remark.trim()) return;
            const ok = await act(() => api(`/api/inquiries/${id}/remarks`, { method: "POST", json: { text: remark } }), "Remark added");
            if (ok) { setRemark(""); detail.reload(); }
          }}>
            <Textarea aria-label="Add remark" rows={1} placeholder="Add a remark…" value={remark} onChange={(e) => setRemark(e.target.value)} className="min-h-10 flex-1" />
            <Button type="submit" variant="secondary" disabled={!remark.trim()}>Add remark</Button>
          </form>
        )}
        <ol className="space-y-0 px-4 py-4 sm:px-5">
          {d.history.map((h) => (
            <li key={h.id} className="relative border-l border-slate-200 pb-4 pl-5 last:pb-0">
              <span className="absolute -left-[5px] top-1.5 h-2.5 w-2.5 rounded-full bg-indigo-500" />
              <p className="whitespace-pre-wrap break-words text-sm text-slate-800">{h.text}</p>
              <p className="text-xs text-slate-400">{h.byName} · {fmtDateTime(h.at)}</p>
            </li>
          ))}
        </ol>
      </Card>

      <Modal open={modal === "kyc"} onOpenChange={(o) => !o && setModal(null)} title="KYC details" description="Used by document verification and the defaulters search">
        <div className="space-y-4">
          <Field label="PAN" error={kycErr} hint={c?.hasPan ? `On file: ${c.panMasked}. Leave blank to keep.` : "10 characters, e.g. ABCDE1234F"}>
            <Input maxLength={10} className="uppercase" value={kyc.pan} onChange={(e) => setKyc({ ...kyc, pan: e.target.value })} />
          </Field>
          <Field label="Office address"><Textarea rows={2} value={kyc.officeAddress} onChange={(e) => setKyc({ ...kyc, officeAddress: e.target.value })} /></Field>
          <Field label="Residence type" hint="Decides electricity bill vs rent agreement">
            <Select value={kyc.residenceType} onChange={(e) => setKyc({ ...kyc, residenceType: e.target.value })}><option value="">Not set</option><option value="Owned">Owned</option><option value="Rented">Rented</option></Select>
          </Field>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={() => setModal(null)}>Cancel</Button>
            <Button loading={kycBusy} onClick={saveKyc}>Save KYC details</Button>
          </div>
        </div>
      </Modal>

      <Modal open={modal === "edit"} onOpenChange={(o) => !o && setModal(null)} title="Edit inquiry" wide>
        <form onSubmit={handleSubmit(saveCustomer)} noValidate className="space-y-4">
          <CustomerFields register={register as never} errors={errors as never} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Loan requirement (₹)" error={errors.loanRequirement?.message}><Input inputMode="decimal" {...register("loanRequirement")} /></Field>
            <Field label="Monthly salary (₹)" error={errors.monthlySalary?.message}><Input inputMode="decimal" {...register("monthlySalary")} /></Field>
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><Button type="button" variant="secondary" onClick={() => setModal(null)}>Cancel</Button><Button type="submit" loading={isSubmitting}>Save changes</Button></div>
        </form>
      </Modal>

      <Modal open={modal === "assign"} onOpenChange={(o) => !o && setModal(null)} title={inq.assignedAgentId ? "Reassign agent" : "Assign agent"}>
        <div className="space-y-4">
          <Field label="Agent"><Select value={agentSel} onChange={(e) => setAgentSel(e.target.value)}><option value="">Unassigned</option>{agents.data?.items.map((a) => <option key={a.uid} value={a.uid}>{a.name}</option>)}</Select></Field>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={() => setModal(null)}>Cancel</Button>
            <Button onClick={async () => { const ok = await act(() => api(`/api/inquiries/${id}/assign`, { method: "POST", json: { agentId: agentSel || null } }), "Agent updated"); if (ok) { setModal(null); reloadAll(); } }}>Save</Button>
          </div>
        </div>
      </Modal>

      <Modal open={modal === "status"} onOpenChange={(o) => !o && setModal(null)} title="Update application status" description={`${inq.inquiryNo} · currently ${inq.status}`}>
        <div className="space-y-4">
          <Field label="New status"><Select value={statusSel} onChange={(e) => setStatusSel(e.target.value)}>{statusOptions.map((s) => <option key={s}>{s}</option>)}</Select></Field>
          <Field label="Remarks"><Textarea rows={3} value={statusRemarks} onChange={(e) => setStatusRemarks(e.target.value)} /></Field>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={() => setModal(null)}>Cancel</Button>
            <Button disabled={statusSel === inq.status} onClick={async () => { const ok = await act(() => api(`/api/inquiries/${id}/status`, { method: "POST", json: { status: statusSel, remarks: statusRemarks } }), "Status updated"); if (ok) { setModal(null); reloadAll(); } }}>Update status</Button>
          </div>
        </div>
      </Modal>

      <EditEmiDialog emi={editEmi} onClose={() => setEditEmi(null)} onDone={emis.reload} />
      <AddEmiDialog open={modal === "emi"} inquiryId={id} onClose={() => setModal(null)} onDone={emis.reload} />
      <RecordPaymentDialog emi={pay} onClose={() => setPay(null)} onDone={emis.reload} />
    </div>
  );
}
