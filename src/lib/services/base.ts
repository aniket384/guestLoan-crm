import "server-only";
import { FieldValue, Timestamp, type DocumentData, type Query } from "firebase-admin/firestore";
import { db, COL } from "@/lib/firebase/admin";
import type { SessionUser } from "@/lib/auth/session";

export const nowIso = () => new Date().toISOString();
export { FieldValue, Timestamp, db, COL };

/** Convert Firestore Timestamps into ISO strings recursively so data is JSON-safe. */
export function plain<T = DocumentData>(data: DocumentData | undefined, id?: string): T {
  const walk = (v: unknown): unknown => {
    if (v instanceof Timestamp) return v.toDate().toISOString();
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return { ...(walk(data ?? {}) as object), ...(id ? { id } : {}) } as T;
}

export async function audit(
  actor: Pick<SessionUser, "uid" | "name" | "role"> | { uid: string; name: string; role: string },
  action: string,
  entityType: string,
  entityId: string,
  summary: string,
  meta: Record<string, unknown> = {},
  tx?: FirebaseFirestore.Transaction,
) {
  const ref = db().collection(COL.auditLogs).doc();
  const data = {
    actorId: actor.uid,
    actorName: actor.name,
    actorRole: actor.role,
    action,
    entityType,
    entityId,
    summary,
    meta,
    createdAt: nowIso(),
    createdAtTs: FieldValue.serverTimestamp(),
  };
  if (tx) tx.set(ref, data);
  else await ref.set(data);
}

/** Resolve a pagination cursor (a doc path). Malformed or foreign-collection cursors are ignored, never a 500. */
export async function cursorSnap(cursor: string | null | undefined, collection?: string) {
  if (!cursor || cursor.length > 200) return null;
  const parts = cursor.split("/");
  if (parts.length !== 2 || parts.some((x) => !x) || (collection && parts[0] !== collection)) return null;
  const snap = await db().doc(cursor).get();
  return snap.exists ? snap : null;
}

export async function paginate<T>(q: Query, limit: number, cursor?: string | null, idKey = "id") {
  let query = q.limit(limit + 1);
  const snap = await cursorSnap(cursor);
  if (snap) query = q.startAfter(snap).limit(limit + 1);
  const res = await query.get();
  const docs = res.docs.slice(0, limit);
  return {
    items: docs.map((d) => plain<T>(d.data(), d.id)),
    nextCursor: res.docs.length > limit ? docs[docs.length - 1].ref.path : null,
    idKey,
  };
}

export function searchKeys(...parts: (string | undefined | null)[]): string[] {
  const keys = new Set<string>();
  for (const p of parts) {
    if (!p) continue;
    for (const w of p.toLowerCase().split(/[\s,]+/).filter(Boolean)) {
      for (let i = 2; i <= Math.min(w.length, 24); i++) keys.add(w.slice(0, i));
    }
  }
  return [...keys];
}
