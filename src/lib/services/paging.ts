import "server-only";
import { z } from "zod";

/** Most documents any single list/report call will read. Above this the result is flagged `incomplete`. */
export const SCAN_MAX = 5000;
const CHUNK = 1000;

/** Paging parameters shared by every capped list endpoint (`limit` = page size shown, `offset` = rows skipped). */
export const pageParams = (defaultLimit = 100) => ({
  limit: z.coerce.number().int().min(1).max(1000).default(defaultLimit),
  offset: z.coerce.number().int().min(0).max(100000).default(0),
});

export type PageMeta = {
  returned: number;
  /** Rows matching the filters (a lower bound when `incomplete`). */
  matched: number;
  limit: number;
  offset: number;
  /** More matching rows exist beyond this page: ask again with a larger limit or offset. */
  hasMore: boolean;
  /** The server stopped reading at SCAN_MAX documents: totals and lists are partial. Narrow the filters. */
  incomplete: boolean;
};

/** Read a query to the end in chunks (default document-id or the query's own order), up to `max` docs. Never silently drops rows. */
export async function scanAll(q: FirebaseFirestore.Query, max = SCAN_MAX) {
  const docs: FirebaseFirestore.QueryDocumentSnapshot[] = [];
  let last: FirebaseFirestore.QueryDocumentSnapshot | undefined;
  for (;;) {
    const take = Math.min(CHUNK, max + 1 - docs.length);
    const snap = await (last ? q.startAfter(last) : q).limit(take).get();
    docs.push(...snap.docs);
    if (snap.docs.length < take || docs.length > max) break;
    last = snap.docs[snap.docs.length - 1];
  }
  const incomplete = docs.length > max;
  return { docs: incomplete ? docs.slice(0, max) : docs, incomplete };
}

export function pageOf<T>(all: T[], p: { limit: number; offset: number }, incomplete = false): { items: T[]; meta: PageMeta } {
  const items = all.slice(p.offset, p.offset + p.limit);
  return {
    items,
    meta: { returned: items.length, matched: all.length, limit: p.limit, offset: p.offset, hasMore: p.offset + items.length < all.length, incomplete },
  };
}
