import { scanAll } from "./paging";
import "server-only";
import { createHash } from "crypto";
import { audit, cursorSnap, db, COL, FieldValue, nowIso, plain, searchKeys } from "./base";
import { todayStr } from "@/lib/dates";
import { can } from "@/lib/auth/permissions";
import { ApiError, forbidden, notFound } from "@/lib/auth/guard";
import type { SessionUser } from "@/lib/auth/session";
import type { CustomerDoc, InquiryDoc } from "@/lib/types";
import type { InquiryStatus } from "@/lib/constants";
import { maskPan } from "@/lib/pan";
import { getUser } from "./users";
import { getSettings } from "./settings";
import type { z } from "zod";
import type { customerInputSchema, inquiryCreateSchema } from "@/lib/validators";

type CustomerInput = z.infer<typeof customerInputSchema>;

export const panHash = (pan: string) => createHash("sha256").update(pan.toUpperCase()).digest("hex");

export async function addHistory(inquiryId: string, actor: { uid: string; name: string }, type: string, text: string, tx?: FirebaseFirestore.Transaction) {
  const ref = db().collection(COL.inquiries).doc(inquiryId).collection("history").doc();
  const data = { type, text, by: actor.uid, byName: actor.name, at: nowIso() };
  if (tx) tx.set(ref, data);
  else await ref.set(data);
}

/** Rejected records can only move again after an explicit, audited admin reopen. */
export function assertNotRejected(inq: Pick<InquiryDoc, "rejected" | "inquiryNo">) {
  if (inq.rejected) throw new ApiError(409, `${inq.inquiryNo} is rejected. An admin must reopen it before it can change.`);
}

export function assertAccess(actor: SessionUser, inq: Pick<InquiryDoc, "assignedAgentId">) {
  if (actor.role === "ADMIN") return;
  if (inq.assignedAgentId !== actor.uid) throw notFound("Inquiry not found");
}

export async function getInquiryRaw(actor: SessionUser, id: string): Promise<InquiryDoc> {
  const s = await db().collection(COL.inquiries).doc(id).get();
  if (!s.exists) throw notFound("Inquiry not found");
  const inq = plain<InquiryDoc>(s.data(), s.id);
  assertAccess(actor, inq);
  return inq;
}

export function presentCustomer(actor: SessionUser, c: CustomerDoc & { panHash?: string; searchKeys?: string[] }) {
  const full = can(actor, "collections.view_full_pan");
  const { panHash: _h, searchKeys: _s, pan, ...rest } = c;
  void _h; void _s;
  return { ...rest, pan: undefined, panMasked: maskPan(pan), hasPan: !!pan, ...(full ? { pan } : {}) } as CustomerDoc & { panMasked: string; hasPan: boolean };
}

export async function getCustomer(id: string): Promise<(CustomerDoc & { panHash?: string }) | null> {
  const s = await db().collection(COL.customers).doc(id).get();
  return s.exists ? plain<CustomerDoc>(s.data(), s.id) : null;
}

async function resolveAgent(agentId: string | null | undefined) {
  if (!agentId) return { id: null, name: null };
  const u = await getUser(agentId);
  if (!u || u.role !== "AGENT" || !u.active) throw new ApiError(400, "Invalid or inactive agent");
  return { id: u.uid, name: u.name };
}

export async function createInquiry(actor: SessionUser, input: z.infer<typeof inquiryCreateSchema>) {
  let agentId = input.assignedAgentId ?? null;
  if (actor.role === "AGENT") {
    if (agentId && agentId !== actor.uid && !can(actor, "inquiry.assign")) throw forbidden("Missing permission: inquiry.assign");
    agentId = agentId ?? actor.uid;
  }
  const agent = await resolveAgent(agentId);
  const c = input.customer;
  const now = nowIso();
  const settings = await getSettings();
  const custRef = db().collection(COL.customers).doc();
  const inqRef = db().collection(COL.inquiries).doc();
  const counterRef = db().collection(COL.systemSettings).doc("counters");
  const result = await db().runTransaction(async (tx) => {
    const cs = await tx.get(counterRef);
    const seq = ((cs.exists ? cs.data()!.inquiry : 0) as number) + 1;
    tx.set(counterRef, { inquiry: seq }, { merge: true });
    const inquiryNo = `INQ-${String(seq).padStart(6, "0")}`;
    const customer = {
      name: c.name, email: c.email, phone: c.phone, address: c.address,
      officeAddress: c.officeAddress ?? "", pan: c.pan || "", panHash: c.pan ? panHash(c.pan) : null,
      residenceType: c.residenceType ?? null, salaryDate: c.salaryDate ?? null,
      searchKeys: searchKeys(c.name, c.email, c.phone, inquiryNo), createdAt: now, updatedAt: now,
    };
    const inquiry = {
      inquiryNo, customerId: custRef.id, customerName: c.name, customerPhone: c.phone, customerEmail: c.email,
      assignedAgentId: agent.id, assignedAgentName: agent.name,
      status: "In Process" as InquiryStatus, remarks: input.remarks ?? "", archived: false,
      loanRequirementMinor: input.loanRequirement ?? null, monthlySalaryMinor: input.monthlySalary ?? null,
      caseStatus: "FRESH", rejected: false, rejection: null,
      createdDate: todayStr(settings.timezone), createdBy: actor.uid, createdAt: now, updatedAt: now, updatedBy: actor.uid,
      searchKeys: customer.searchKeys,
    };
    tx.set(custRef, customer);
    tx.set(inqRef, inquiry);
    tx.set(db().collection(COL.applications).doc(inqRef.id), {
      inquiryId: inqRef.id, customerId: custRef.id, customerName: c.name, inquiryNo, status: "In Process", assignedAgentId: agent.id, assignedAgentName: agent.name,
      remarks: "", updatedBy: actor.uid, updatedByName: actor.name, createdDate: inquiry.createdDate, createdAt: now, updatedAt: now,
    });
    tx.set(db().collection(COL.applications).doc(inqRef.id).collection("history").doc(), { from: null, to: "In Process", remarks: "Inquiry created", by: actor.uid, byName: actor.name, at: now });
    tx.set(inqRef.collection("history").doc(), { type: "created", text: `Inquiry ${inquiryNo} created`, by: actor.uid, byName: actor.name, at: now });
    await audit(actor, "inquiry.create", "inquiry", inqRef.id, `Created ${inquiryNo}`, {}, tx);
    return { id: inqRef.id, inquiryNo };
  });
  return result;
}

export type InquiryFilters = {
  q?: string; status?: string; agentId?: string; from?: string; to?: string; archived?: boolean; cursor?: string | null; limit?: number;
  caseStatus?: string; rejected?: boolean;
};

export async function listInquiries(actor: SessionUser, f: InquiryFilters) {
  const limit = Math.min(f.limit ?? 20, 100);
  let q: FirebaseFirestore.Query = db().collection(COL.inquiries).where("archived", "==", !!f.archived);
  const scoped = actor.role === "ADMIN" ? f.agentId : actor.uid;
  if (scoped) q = q.where("assignedAgentId", "==", scoped);
  if (f.status) q = q.where("status", "==", f.status);
  const term = f.q?.trim().toLowerCase().split(/\s+/)[0];
  // Case status (legacy records have none = FRESH) and rejected (missing = false) are filtered in memory,
  // so they use the same offset-paged scan as search; no new composite indexes are needed.
  if (term || f.caseStatus || f.rejected !== undefined) {
    if (term) q = q.where("searchKeys", "array-contains", term.slice(0, 24));
    const { docs, incomplete } = await scanAll(q);
    let items = docs.map((d) => plain<InquiryDoc & { searchKeys?: string[] }>(d.data(), d.id));
    items = items.filter((i) => (!f.from || i.createdDate >= f.from) && (!f.to || i.createdDate <= f.to));
    if (f.caseStatus) items = items.filter((i) => (i.caseStatus ?? "FRESH") === f.caseStatus);
    if (f.rejected !== undefined) items = items.filter((i) => !!i.rejected === f.rejected);
    const rest = (f.q ?? "").trim().toLowerCase().split(/\s+/).filter(Boolean).slice(1);
    items = items.filter((i) => rest.every((w) => (i.searchKeys ?? []).includes(w.slice(0, 24))));
    items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    // Results are paged by offset ("o:<n>" cursor) so no match is ever hidden behind the first page.
    const off = f.cursor?.startsWith("o:") ? Math.max(0, parseInt(f.cursor.slice(2), 10) || 0) : 0;
    const page = items.slice(off, off + limit).map(stripKeys);
    return { items: page, nextCursor: off + limit < items.length ? `o:${off + limit}` : null, incomplete };
  }
  if (f.from) q = q.where("createdDate", ">=", f.from);
  if (f.to) q = q.where("createdDate", "<=", f.to);
  q = q.orderBy("createdDate", "desc");
  let query = q.limit(limit + 1);
  const cs = await cursorSnap(f.cursor, COL.inquiries);
  if (cs) query = q.startAfter(cs).limit(limit + 1);
  const res = await query.get();
  const docs = res.docs.slice(0, limit);
  return {
    items: docs.map((d) => stripKeys(plain<InquiryDoc & { searchKeys?: string[] }>(d.data(), d.id))),
    nextCursor: res.docs.length > limit ? docs[docs.length - 1].ref.path : null,
  };
}
function stripKeys<T extends { searchKeys?: string[] }>(i: T): Omit<T, "searchKeys"> {
  const { searchKeys: _k, ...rest } = i;
  void _k;
  return rest;
}

export async function getInquiryDetail(actor: SessionUser, id: string) {
  const inq = await getInquiryRaw(actor, id);
  const customer = await getCustomer(inq.customerId);
  const histSnap = await db().collection(COL.inquiries).doc(id).collection("history").orderBy("at", "desc").limit(200).get();
  const { searchKeys: _k, ...inquiry } = inq as InquiryDoc & { searchKeys?: string[] };
  void _k;
  return {
    inquiry,
    customer: customer ? presentCustomer(actor, customer) : null,
    history: histSnap.docs.map((d) => plain<{ id: string; type: string; text: string; byName: string; at: string }>(d.data(), d.id)),
  };
}

export async function updateInquiry(
  actor: SessionUser,
  id: string,
  patch: { customer?: Partial<CustomerInput>; remarks?: string; loanRequirement?: number; monthlySalary?: number },
) {
  const inq = await getInquiryRaw(actor, id);
  const now = nowIso();
  const custRef = db().collection(COL.customers).doc(inq.customerId);
  const changed: string[] = [];
  await db().runTransaction(async (tx) => {
    const cSnap = await tx.get(custRef);
    const cust = cSnap.data() as CustomerDoc;
    const upd: Record<string, unknown> = {};
    const iupd: Record<string, unknown> = { updatedAt: now, updatedBy: actor.uid };
    const pc = patch.customer ?? {};
    for (const k of ["name", "email", "phone", "address", "officeAddress", "residenceType", "salaryDate"] as const) {
      if (pc[k] !== undefined && pc[k] !== (cust as unknown as Record<string, unknown>)[k]) {
        upd[k] = pc[k] ?? null;
        changed.push(k);
      }
    }
    if (pc.pan) {
      upd.pan = pc.pan;
      upd.panHash = panHash(pc.pan);
      changed.push("pan");
    }
    // All reads must happen before any write inside a transaction.
    const infoMap: Record<string, string> = { email: "email", address: "home_address", officeAddress: "office_address", salaryDate: "salary_date" };
    const staleDocs: FirebaseFirestore.DocumentReference[] = [];
    if (Object.keys(upd).length) {
      for (const k of changed) {
        const itemKey = infoMap[k];
        if (!itemKey) continue;
        const dref = db().collection(COL.documents).doc(`${id}__${itemKey}`);
        if ((await tx.get(dref)).exists) staleDocs.push(dref);
      }
      const merged = { ...cust, ...upd } as CustomerDoc;
      const keys = searchKeys(merged.name, merged.email, merged.phone, inq.inquiryNo);
      upd.searchKeys = keys;
      upd.updatedAt = now;
      tx.update(custRef, upd);
      Object.assign(iupd, { customerName: merged.name, customerPhone: merged.phone, customerEmail: merged.email, searchKeys: keys });
      // Changed info fields invalidate prior verification of the matching checklist items.
      for (const dref of staleDocs) tx.set(dref, { status: "Uploaded", verifiedBy: null, verifiedByName: null, verifiedAt: null, rejectionReason: null, updatedAt: now }, { merge: true });
    }
    if (patch.remarks !== undefined && patch.remarks !== inq.remarks) { iupd.remarks = patch.remarks; changed.push("remarks"); }
    if (patch.loanRequirement !== undefined && patch.loanRequirement !== inq.loanRequirementMinor) { iupd.loanRequirementMinor = patch.loanRequirement; changed.push("loanRequirement"); }
    if (patch.monthlySalary !== undefined && patch.monthlySalary !== inq.monthlySalaryMinor) { iupd.monthlySalaryMinor = patch.monthlySalary; changed.push("monthlySalary"); }
    tx.update(db().collection(COL.inquiries).doc(id), iupd);
    if (iupd.customerName) {
      tx.update(db().collection(COL.applications).doc(id), { customerName: iupd.customerName, updatedAt: now });
    }
    if (changed.length) tx.set(db().collection(COL.inquiries).doc(id).collection("history").doc(), { type: "edited", text: `Updated: ${changed.join(", ")}`, by: actor.uid, byName: actor.name, at: now });
    await audit(actor, "inquiry.update", "inquiry", id, `Updated ${inq.inquiryNo}`, { fields: changed }, tx);
  });
  // propagate denormalized name/phone to EMI records
  if (patch.customer?.name || patch.customer?.phone) {
    const emis = await db().collection(COL.emiRecords).where("inquiryId", "==", id).get();
    const b = db().batch();
    emis.docs.forEach((d) => b.update(d.ref, { ...(patch.customer?.name ? { customerName: patch.customer.name } : {}), ...(patch.customer?.phone ? { customerPhone: patch.customer.phone } : {}) }));
    if (!emis.empty) await b.commit();
  }
  return { ok: true, changed };
}

export async function assignAgent(actor: SessionUser, id: string, agentId: string | null) {
  const inq = await getInquiryRaw(actor, id);
  assertNotRejected(inq);
  const agent = await resolveAgent(agentId);
  const now = nowIso();
  const b = db().batch();
  b.update(db().collection(COL.inquiries).doc(id), { assignedAgentId: agent.id, assignedAgentName: agent.name, updatedAt: now, updatedBy: actor.uid });
  b.update(db().collection(COL.applications).doc(id), { assignedAgentId: agent.id, assignedAgentName: agent.name, updatedAt: now });
  const emis = await db().collection(COL.emiRecords).where("inquiryId", "==", id).get();
  emis.docs.forEach((d) => b.update(d.ref, { assignedAgentId: agent.id, assignedAgentName: agent.name }));
  b.set(db().collection(COL.inquiries).doc(id).collection("history").doc(), {
    type: "assigned", text: inq.assignedAgentName ? `Reassigned from ${inq.assignedAgentName} to ${agent.name ?? "Unassigned"}` : `Assigned to ${agent.name ?? "Unassigned"}`,
    by: actor.uid, byName: actor.name, at: now,
  });
  await b.commit();
  await audit(actor, inq.assignedAgentId ? "inquiry.reassign" : "inquiry.assign", "inquiry", id, `${inq.inquiryNo} → ${agent.name ?? "Unassigned"}`);
  return { ok: true };
}

export async function addRemark(actor: SessionUser, id: string, text: string) {
  await getInquiryRaw(actor, id);
  await addHistory(id, actor, "remark", text);
  await db().collection(COL.inquiries).doc(id).update({ updatedAt: nowIso(), updatedBy: actor.uid, lastRemark: text });
  return { ok: true };
}

export async function archiveInquiry(actor: SessionUser, id: string, archive: boolean) {
  const inq = await getInquiryRaw(actor, id);
  if (archive) {
    // Safe-delete rule: block when financial records exist.
    const emi = await db().collection(COL.emiRecords).where("inquiryId", "==", id).limit(1).get();
    if (!emi.empty) throw new ApiError(409, "Cannot archive: inquiry has EMI / financial records");
  }
  await db().collection(COL.inquiries).doc(id).update({ archived: archive, updatedAt: nowIso(), updatedBy: actor.uid });
  await addHistory(id, actor, archive ? "archived" : "restored", archive ? "Inquiry archived" : "Inquiry restored");
  await audit(actor, archive ? "inquiry.archive" : "inquiry.restore", "inquiry", id, `${archive ? "Archived" : "Restored"} ${inq.inquiryNo}`);
  return { ok: true };
}
void FieldValue;
