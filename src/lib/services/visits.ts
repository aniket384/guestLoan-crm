import "server-only";
import { randomUUID } from "crypto";
import type { z } from "zod";
import { bucket } from "@/lib/firebase/admin";
import { audit, db, COL, nowIso, plain } from "./base";
import { pageOf, scanAll } from "./paging";
import { todayStr } from "@/lib/dates";
import { ApiError, badRequest, notFound } from "@/lib/auth/guard";
import type { SessionUser } from "@/lib/auth/session";
import type { InquiryDoc, LoanDoc, VisitDoc } from "@/lib/types";
import type { VisitStatus } from "@/lib/constants";
import { addHistory, getInquiryRaw } from "./inquiries";
import { getUser } from "./users";
import { getSettings } from "./settings";
import { readValidatedImage, safeFileName } from "./uploads";
import { MAX_VISIT_PHOTOS, normalizeLocation, type visitAssignSchema, type visitPatchSchema, type visitRecordSchema } from "@/lib/validators/visits";

type PhotoMeta = { path: string; name: string; contentType: string; size: number; uploadedAt: string; uploadedBy: string };
type VisitRaw = VisitDoc & { photoMeta?: PhotoMeta[] };

/** Loan account number to show against a visit/call: the ACTIVE loan's number when a loan exists, otherwise the inquiry number. */
export async function loanRefFor(inq: Pick<InquiryDoc, "id" | "inquiryNo">): Promise<{ loanId: string | null; loanNo: string }> {
  const s = await db().collection(COL.loans).where("inquiryId", "==", inq.id).get();
  const loans = s.docs.map((d) => plain<LoanDoc>(d.data(), d.id)).filter((l) => l.status === "ACTIVE").sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return loans[0] ? { loanId: loans[0].id, loanNo: loans[0].loanNo } : { loanId: null, loanNo: inq.inquiryNo };
}

/** Response shape: storage paths are never returned; photos are only reachable through the authorised endpoint. */
export function presentVisit(v: VisitRaw) {
  const { photoPaths, photoMeta, ...rest } = v;
  void photoPaths;
  const photos = (photoMeta ?? []).map((p, index) => ({ index, name: p.name, contentType: p.contentType, size: p.size, uploadedAt: p.uploadedAt }));
  return { ...rest, photos, photoCount: photos.length };
}

export type VisitView = ReturnType<typeof presentVisit>;

function assertScope(actor: SessionUser, v: Pick<VisitDoc, "assignedAgentId">) {
  if (actor.role !== "ADMIN" && v.assignedAgentId !== actor.uid) throw notFound("Visit not found");
}

async function loadVisit(actor: SessionUser, id: string): Promise<VisitRaw> {
  const s = await db().collection(COL.fieldVisits).doc(id).get();
  if (!s.exists) throw notFound("Visit not found");
  const v = plain<VisitRaw>(s.data(), s.id);
  assertScope(actor, v);
  return v;
}

async function resolveAgent(agentId: string) {
  const u = await getUser(agentId);
  if (!u || u.role !== "AGENT" || !u.active) throw badRequest("Invalid or inactive agent");
  return { id: u.uid, name: u.name };
}

export async function assignVisit(actor: SessionUser, input: z.infer<typeof visitAssignSchema>) {
  const inq = await getInquiryRaw(actor, input.inquiryId);
  if (inq.archived) throw badRequest("Inquiry is archived");
  const agent = await resolveAgent(input.agentId);
  const ref = await loanRefFor(inq);
  const now = nowIso();
  const doc: Omit<VisitDoc, "id"> & { remarks: string } = {
    inquiryId: inq.id, loanId: ref.loanId, loanNo: ref.loanNo, customerId: inq.customerId, customerName: inq.customerName,
    assignedAgentId: agent.id, assignedAgentName: agent.name, assignedBy: actor.uid, scheduledFor: input.scheduledFor ?? null,
    status: "ASSIGNED", visitType: null, visitAt: null, remarks: input.remarks ?? "", photoPaths: [], location: null, createdAt: now, updatedAt: now,
  };
  const vref = db().collection(COL.fieldVisits).doc();
  await vref.set({ ...doc, photoMeta: [] });
  await audit(actor, "visit.assign", "visit", vref.id, `Field visit assigned to ${agent.name} for ${inq.customerName} (${ref.loanNo})`, { inquiryId: inq.id, agentId: agent.id });
  await addHistory(inq.id, actor, "visit", `Field visit assigned to ${agent.name}`);
  return { id: vref.id };
}

export type VisitFilters = { status?: VisitStatus; agentId?: string; inquiryId?: string; from?: string; to?: string };

const sortKey = (v: VisitDoc) => v.visitAt ?? v.scheduledFor ?? v.createdAt;

export async function listVisits(actor: SessionUser, f: VisitFilters, page: { limit: number; offset: number }) {
  const settings = await getSettings();
  let q: FirebaseFirestore.Query = db().collection(COL.fieldVisits);
  const scoped = actor.role === "ADMIN" ? f.agentId : actor.uid;
  if (scoped) q = q.where("assignedAgentId", "==", scoped);
  if (f.inquiryId) q = q.where("inquiryId", "==", f.inquiryId);
  if (f.status) q = q.where("status", "==", f.status);
  const { docs, incomplete } = await scanAll(q);
  const dayOf = (v: VisitDoc) => todayStr(settings.timezone, new Date(sortKey(v)));
  const items = docs
    .map((d) => plain<VisitRaw>(d.data(), d.id))
    .filter((v) => (!f.from || dayOf(v) >= f.from) && (!f.to || dayOf(v) <= f.to))
    .sort((a, b) => sortKey(b).localeCompare(sortKey(a)));
  const { items: rows, meta } = pageOf(items, page, incomplete);
  return { items: rows.map(presentVisit), meta };
}

export async function getVisit(actor: SessionUser, id: string) {
  return presentVisit(await loadVisit(actor, id));
}

export async function recordVisit(actor: SessionUser, id: string, input: z.infer<typeof visitRecordSchema>) {
  const ref = db().collection(COL.fieldVisits).doc(id);
  const visitAt = input.visitAt ? new Date(input.visitAt).toISOString() : nowIso();
  if (new Date(visitAt).getTime() > Date.now() + 5 * 60_000) throw badRequest("Visit time cannot be in the future");
  const loc = input.location ? normalizeLocation(input.location) : null;
  if (loc && !loc.ok) throw badRequest(loc.error);
  let summary = "";
  await db().runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists) throw notFound("Visit not found");
    const v = plain<VisitRaw>(s.data(), s.id);
    assertScope(actor, v);
    if (v.status === "VISITED") throw new ApiError(409, "This visit is already recorded");
    if (v.status === "CANCELLED") throw new ApiError(409, "This visit was cancelled");
    tx.update(ref, {
      status: input.status, visitType: input.visitType ?? null, visitAt, remarks: input.remarks ?? "",
      location: loc && loc.ok ? loc.value : null, updatedAt: nowIso(), recordedBy: actor.uid, recordedByName: actor.name,
    });
    summary = `Visit to ${v.customerName} (${v.loanNo}) recorded as ${input.status}${input.visitType ? ` at ${input.visitType}` : ""}`;
    await audit(actor, "visit.record", "visit", id, summary, { status: input.status, visitType: input.visitType ?? null, locationSource: loc && loc.ok ? loc.value.source : null }, tx);
  });
  const v = await loadVisit(actor, id);
  await addHistory(v.inquiryId, actor, "visit", `Field visit ${input.status === "VISITED" ? "completed" : "marked not available"}${input.visitType ? ` (${input.visitType})` : ""}`);
  return { ok: true };
}

export async function addVisitPhoto(actor: SessionUser, id: string, file: File) {
  const first = await loadVisit(actor, id); // scope + existence before reading the upload
  if (first.status === "CANCELLED") throw new ApiError(409, "This visit was cancelled");
  if ((first.photoMeta?.length ?? 0) >= MAX_VISIT_PHOTOS) throw badRequest(`A visit can have at most ${MAX_VISIT_PHOTOS} photos`);
  const buf = await readValidatedImage(file);
  const path = `visit-photos/${id}/${randomUUID()}-${safeFileName(file.name)}`;
  await bucket().file(path).save(buf, { contentType: file.type, resumable: false, metadata: { cacheControl: "private, max-age=0" } });
  const meta: PhotoMeta = { path, name: file.name, contentType: file.type, size: file.size, uploadedAt: nowIso(), uploadedBy: actor.uid };
  const ref = db().collection(COL.fieldVisits).doc(id);
  try {
    await db().runTransaction(async (tx) => {
      const s = await tx.get(ref);
      if (!s.exists) throw notFound("Visit not found");
      const v = plain<VisitRaw>(s.data(), s.id);
      if (v.status === "CANCELLED") throw new ApiError(409, "This visit was cancelled");
      const list = v.photoMeta ?? [];
      if (list.length >= MAX_VISIT_PHOTOS) throw badRequest(`A visit can have at most ${MAX_VISIT_PHOTOS} photos`);
      tx.update(ref, { photoMeta: [...list, meta], photoPaths: [...list.map((p) => p.path), path], updatedAt: nowIso() });
      await audit(actor, "visit.photo.upload", "visit", id, `Photo added to visit for ${v.customerName}`, { fileName: file.name }, tx);
    });
  } catch (e) {
    await bucket().file(path).delete().catch(() => undefined); // do not leave orphaned private files behind
    throw e;
  }
  return { ok: true };
}

export async function getVisitPhoto(actor: SessionUser, id: string, index: number) {
  const v = await loadVisit(actor, id);
  const p = v.photoMeta?.[index];
  if (!p) throw notFound("Photo not found");
  const [buf] = await bucket().file(p.path).download();
  await audit(actor, "visit.photo.access", "visit", id, `Viewed visit photo ${p.name}`);
  return { photo: p, buf };
}

export async function updateVisit(actor: SessionUser, id: string, input: z.infer<typeof visitPatchSchema>) {
  const ref = db().collection(COL.fieldVisits).doc(id);
  const agent = input.action === "reassign" ? await resolveAgent(input.agentId) : null;
  let inquiryId = "";
  let text = "";
  await db().runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists) throw notFound("Visit not found");
    const v = plain<VisitRaw>(s.data(), s.id);
    assertScope(actor, v);
    inquiryId = v.inquiryId;
    if (v.status === "VISITED") throw new ApiError(409, "A completed visit cannot be changed");
    if (v.status === "CANCELLED") throw new ApiError(409, "This visit is already cancelled");
    const now = nowIso();
    if (input.action === "cancel") {
      tx.update(ref, { status: "CANCELLED", cancelReason: input.reason, cancelledBy: actor.uid, cancelledAt: now, updatedAt: now });
      text = `Field visit cancelled: ${input.reason}`;
    } else {
      tx.update(ref, {
        assignedAgentId: agent!.id, assignedAgentName: agent!.name, assignedBy: actor.uid, status: "ASSIGNED",
        ...(input.scheduledFor !== undefined ? { scheduledFor: input.scheduledFor } : {}), updatedAt: now,
      });
      text = `Field visit reassigned from ${v.assignedAgentName ?? "—"} to ${agent!.name}`;
    }
    await audit(actor, `visit.${input.action}`, "visit", id, text, { agentId: agent?.id ?? null }, tx);
  });
  await addHistory(inquiryId, actor, "visit", text);
  return { ok: true };
}
