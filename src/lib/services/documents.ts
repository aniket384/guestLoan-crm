import { pageOf, scanAll } from "./paging";
import "server-only";
import { randomUUID } from "crypto";
import { bucket } from "@/lib/firebase/admin";
import { audit, db, COL, nowIso, plain } from "./base";
import { ALLOWED_UPLOAD_TYPES, CHECKLIST, MAX_UPLOAD_BYTES, type DocStatus } from "@/lib/constants";
import { ApiError, badRequest, notFound } from "@/lib/auth/guard";
import type { SessionUser } from "@/lib/auth/session";
import type { CustomerDoc, DocFile, DocumentDoc } from "@/lib/types";
import { addHistory, getCustomer, getInquiryRaw } from "./inquiries";

const docId = (inquiryId: string, itemKey: string) => `${inquiryId}__${itemKey}`;
const def = (key: string) => {
  const d = CHECKLIST.find((c) => c.key === key);
  if (!d) throw notFound("Unknown checklist item");
  return d;
};

function infoValue(key: string, c: CustomerDoc): string {
  switch (key) {
    case "email": return c.email ?? "";
    case "home_address": return c.address ?? "";
    case "office_address": return c.officeAddress ?? "";
    case "salary_date": return c.salaryDate ? String(c.salaryDate) : "";
    default: return "";
  }
}

export function applicable(key: string, c: CustomerDoc): boolean {
  const d = def(key);
  return !d.residence || !c.residenceType || d.residence === c.residenceType;
}

export type ChecklistRow = {
  key: string; label: string; kind: "document" | "info"; group: string; required: boolean; help?: string; multi?: boolean;
  status: DocStatus; value?: string; files: Omit<DocFile, "path">[]; rejectionReason?: string | null;
  verifiedByName?: string | null; verifiedAt?: string | null; applicable: boolean; note?: string;
};

export function buildChecklist(c: CustomerDoc, docs: DocumentDoc[]) {
  const byKey = new Map(docs.map((d) => [d.itemKey, d]));
  const rows: ChecklistRow[] = CHECKLIST.map((d) => {
    const rec = byKey.get(d.key);
    const value = d.kind === "info" ? infoValue(d.key, c) : undefined;
    const isApplicable = applicable(d.key, c);
    let status: DocStatus = rec?.status ?? "Not Uploaded";
    if (d.kind === "info" && !rec) status = value ? "Uploaded" : "Not Uploaded";
    if (d.kind === "info" && !value) status = "Not Uploaded";
    const residenceUnset = !!d.residence && !c.residenceType;
    return {
      key: d.key, label: d.label, kind: d.kind, group: d.group, required: d.required && !residenceUnset, help: d.help, multi: d.multi,
      status, value, files: (rec?.files ?? []).map(({ path: _p, ...f }) => (void _p, f)), rejectionReason: rec?.rejectionReason,
      verifiedByName: rec?.verifiedByName, verifiedAt: rec?.verifiedAt, applicable: isApplicable || residenceUnset,
      note: residenceUnset ? "Set residence type (Owned / Rented) on the customer to make this required." : undefined,
    };
  }).filter((r) => r.applicable);
  // Requirement units: each required item counts once; an anyOf group (e.g. ID card OR offer letter) counts once.
  const units: { rows: ChecklistRow[] }[] = [];
  const seen = new Set<string>();
  for (const r of rows.filter((x) => x.required)) {
    const g = CHECKLIST.find((c) => c.key === r.key)?.anyOf;
    if (!g) { units.push({ rows: [r] }); continue; }
    if (seen.has(g)) continue;
    seen.add(g);
    units.push({ rows: rows.filter((x) => CHECKLIST.find((c) => c.key === x.key)?.anyOf === g) });
  }
  const unitStatus = (u: { rows: ChecklistRow[] }) => (u.rows.some((r) => r.status === "Verified") ? "ok" : u.rows.some((r) => r.status === "Uploaded" || r.status === "Pending Verification") ? "pending" : "missing");
  const verified = units.filter((u) => unitStatus(u) === "ok").length;
  return {
    rows,
    summary: {
      required: units.length,
      verified,
      pending: units.filter((u) => unitStatus(u) === "pending").length,
      missing: units.filter((u) => unitStatus(u) === "missing").length,
      completion: units.length ? Math.round((verified / units.length) * 100) : 0,
    },
  };
}

async function loadDocs(inquiryId: string) {
  const snap = await db().collection(COL.documents).where("inquiryId", "==", inquiryId).get();
  return snap.docs.map((d) => plain<DocumentDoc>(d.data(), d.id));
}

export async function getChecklist(actor: SessionUser, inquiryId: string) {
  const inq = await getInquiryRaw(actor, inquiryId);
  const c = await getCustomer(inq.customerId);
  if (!c) throw notFound("Customer not found");
  return buildChecklist(c, await loadDocs(inquiryId));
}

/** Verify the real file signature; the client-declared MIME type alone is not trusted. */
export function matchesMagic(type: string, b: Buffer): boolean {
  const at = (o: number, sig: number[]) => sig.every((v, i) => b[o + i] === v);
  if (type === "application/pdf") return at(0, [0x25, 0x50, 0x44, 0x46, 0x2d]);
  if (type === "image/jpeg") return at(0, [0xff, 0xd8, 0xff]);
  if (type === "image/png") return at(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (type === "image/webp") return at(0, [0x52, 0x49, 0x46, 0x46]) && at(8, [0x57, 0x45, 0x42, 0x50]);
  return false;
}

export async function uploadDocument(actor: SessionUser, inquiryId: string, itemKey: string, file: File) {
  const d = def(itemKey);
  if (d.kind !== "document") throw badRequest("This item is not a file upload");
  if (!ALLOWED_UPLOAD_TYPES.includes(file.type)) throw badRequest("Only PDF, JPG, PNG or WEBP files are allowed");
  if (file.size > MAX_UPLOAD_BYTES) throw badRequest("File exceeds 10 MB");
  if (file.size === 0) throw badRequest("File is empty");
  const inq = await getInquiryRaw(actor, inquiryId);
  const c = await getCustomer(inq.customerId);
  if (!c || !applicable(itemKey, c)) throw badRequest("Item not applicable for this customer");
  const buf = Buffer.from(await file.arrayBuffer());
  if (!matchesMagic(file.type, buf)) throw badRequest("File content does not match its type");
  const safeName = file.name.replace(/[^\w.\-]+/g, "_").slice(-80) || "file";
  const path = `documents/${inquiryId}/${itemKey}/${randomUUID()}-${safeName}`;
  await bucket().file(path).save(buf, { contentType: file.type, resumable: false, metadata: { cacheControl: "private, max-age=0" } });
  const now = nowIso();
  const rec: DocFile = { path, name: file.name, size: file.size, contentType: file.type, uploadedAt: now, uploadedBy: actor.uid };
  const ref = db().collection(COL.documents).doc(docId(inquiryId, itemKey));
  await db().runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const prev = s.exists ? (s.data() as DocumentDoc & { archivedFiles?: DocFile[] }) : null;
    if (prev?.status === "Verified") throw new ApiError(409, "Document already verified; request re-upload first");
    let files = [rec];
    let archived = prev?.archivedFiles ?? [];
    if (d.multi) {
      files = [...(prev?.files ?? []), rec];
      if (files.length > 6) throw badRequest("Maximum 6 files allowed");
    } else if (prev?.files?.length) archived = [...archived, ...prev.files];
    tx.set(ref, {
      inquiryId, customerId: inq.customerId, itemKey, status: "Pending Verification", files, archivedFiles: archived,
      rejectionReason: null, verifiedBy: null, verifiedByName: null, verifiedAt: null, updatedAt: now,
    });
    await audit(actor, "document.upload", "document", ref.id, `${d.label} uploaded for ${inq.inquiryNo}`, { fileName: file.name }, tx);
  });
  await addHistory(inquiryId, actor, "document", `Uploaded ${d.label} (${file.name})`);
  return { ok: true };
}

export async function removeFile(actor: SessionUser, inquiryId: string, itemKey: string, index: number) {
  const d = def(itemKey);
  const inq = await getInquiryRaw(actor, inquiryId);
  const ref = db().collection(COL.documents).doc(docId(inquiryId, itemKey));
  await db().runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists) throw notFound("Document not found");
    const rec = s.data() as DocumentDoc & { archivedFiles?: DocFile[] };
    if (rec.status === "Verified") throw new ApiError(409, "Verified documents cannot be removed");
    const f = rec.files[index];
    if (!f) throw notFound("File not found");
    const files = rec.files.filter((_, i) => i !== index);
    tx.update(ref, { files, archivedFiles: [...(rec.archivedFiles ?? []), f], status: files.length ? rec.status : "Not Uploaded", updatedAt: nowIso() });
  });
  await addHistory(inquiryId, actor, "document", `Removed a file from ${d.label}`);
  await audit(actor, "document.remove", "document", docId(inquiryId, itemKey), `File removed from ${d.label} on ${inq.inquiryNo}`);
  return { ok: true };
}

export async function reviewItem(actor: SessionUser, inquiryId: string, itemKey: string, action: "verify" | "reject" | "request_reupload", reason?: string) {
  const d = def(itemKey);
  const inq = await getInquiryRaw(actor, inquiryId);
  const c = await getCustomer(inq.customerId);
  if (!c) throw notFound("Customer not found");
  const ref = db().collection(COL.documents).doc(docId(inquiryId, itemKey));
  const now = nowIso();
  await db().runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const rec = s.exists ? (s.data() as DocumentDoc) : null;
    if (d.kind === "document" && !rec?.files?.length) throw badRequest("No file uploaded for this item");
    if (d.kind === "info" && !infoValue(itemKey, c)) throw badRequest("No value provided for this item");
    if (action === "verify" && d.kind === "document" && d.multi && (rec?.files.length ?? 0) < 3) throw badRequest("At least 3 files (months) are required before verification");
    const status: DocStatus = action === "verify" ? "Verified" : action === "reject" ? "Rejected" : "Re-upload Required";
    tx.set(ref, {
      inquiryId, customerId: inq.customerId, itemKey, files: rec?.files ?? [], status,
      rejectionReason: action === "verify" ? null : reason ?? null,
      verifiedBy: actor.uid, verifiedByName: actor.name, verifiedAt: now, updatedAt: now,
    }, { merge: true });
    await audit(actor, `document.${action}`, "document", ref.id, `${d.label}: ${status} (${inq.inquiryNo})`, { reason }, tx);
  });
  const label = action === "verify" ? "Verified" : action === "reject" ? "Rejected" : "Requested re-upload of";
  await addHistory(inquiryId, actor, "document", `${label} ${d.label}${reason ? ` — ${reason}` : ""}`);
  return { ok: true };
}

export async function authorizeFile(actor: SessionUser, inquiryId: string, itemKey: string, index: number) {
  await getInquiryRaw(actor, inquiryId);
  const s = await db().collection(COL.documents).doc(docId(inquiryId, itemKey)).get();
  const f = (s.data() as DocumentDoc | undefined)?.files?.[index];
  if (!f) throw notFound("File not found");
  const [buf] = await bucket().file(f.path).download();
  await audit(actor, "document.access", "document", s.id, `Accessed ${f.name}`);
  return { file: f, buf };
}

/** Org-wide document queue for Document Verification module. */
export async function listDocumentQueue(actor: SessionUser, filter: "pending" | "rejected" | "all", page: { limit: number; offset: number } = { limit: 100, offset: 0 }) {
  let q: FirebaseFirestore.Query = db().collection(COL.documents);
  if (filter === "pending") q = q.where("status", "in", ["Pending Verification", "Uploaded"]);
  if (filter === "rejected") q = q.where("status", "in", ["Rejected", "Re-upload Required"]);
  const { docs, incomplete } = await scanAll(q);
  let items = docs.map((d) => plain<DocumentDoc>(d.data(), d.id));
  const inqIds = [...new Set(items.map((i) => i.inquiryId))];
  const inqSnaps = inqIds.length ? await db().getAll(...inqIds.map((id) => db().collection(COL.inquiries).doc(id))) : [];
  const inqMap = new Map(inqSnaps.filter((s) => s.exists).map((s) => [s.id, s.data()!]));
  items = items.filter((i) => {
    const inq = inqMap.get(i.inquiryId);
    if (!inq) return false;
    return actor.role === "ADMIN" || inq.assignedAgentId === actor.uid;
  });
  const rows = items
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map((i) => {
      const inq = inqMap.get(i.inquiryId)!;
      return {
        id: i.id, inquiryId: i.inquiryId, inquiryNo: inq.inquiryNo as string, customerName: inq.customerName as string,
        agent: (inq.assignedAgentName as string) ?? null, itemKey: i.itemKey, label: CHECKLIST.find((c) => c.key === i.itemKey)?.label ?? i.itemKey,
        status: i.status, updatedAt: i.updatedAt,
      };
    });
  return pageOf(rows, page, incomplete);
}
