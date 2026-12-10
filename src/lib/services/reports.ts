import { SCAN_MAX, pageOf, pageParams, scanAll } from "./paging";
import "server-only";
import { z } from "zod";
import { db, COL, plain } from "./base";
import { INQUIRY_STATUSES } from "@/lib/constants";
import { isDateStr, todayStr } from "@/lib/dates";
import { toCsv } from "@/lib/csv";
import type { SessionUser } from "@/lib/auth/session";
import type { InquiryDoc } from "@/lib/types";
import { getSettings } from "./settings";
import { collectionSummary } from "./collections";

export const salesQuery = z.object({
  from: z.string().refine(isDateStr).optional(),
  to: z.string().refine(isDateStr).optional(),
  agentId: z.string().optional(),
});
export const salesPageQuery = salesQuery.extend(pageParams(100));

export function csvResponse(filename: string, headers: string[], rows: (string | number)[][], incomplete = false) {
  const note = incomplete ? [[`INCOMPLETE EXPORT: more than ${SCAN_MAX} records match. Narrow the date range or agent and export again.`]] : [];
  return new Response("﻿" + toCsv(headers, [...rows, ...(note as (string | number)[][])]), {
    headers: { ...(incomplete ? { "X-Export-Incomplete": "true" } : {}), "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "private, no-store" },
  });
}

export async function dailySales(actor: SessionUser, p: z.infer<typeof salesQuery>, page: { limit: number; offset: number } = { limit: 100, offset: 0 }) {
  const s = await getSettings();
  const today = todayStr(s.timezone);
  const from = p.from ?? today;
  const to = p.to ?? today;
  let q: FirebaseFirestore.Query = db().collection(COL.inquiries).where("archived", "==", false);
  const scoped = actor.role === "ADMIN" ? p.agentId : actor.uid;
  if (scoped) q = q.where("assignedAgentId", "==", scoped);
  const { docs, incomplete } = await scanAll(q.where("createdDate", ">=", from).where("createdDate", "<=", to).orderBy("createdDate", "desc"));
  const items = docs.map((d) => {
    const { searchKeys: _k, ...rest } = plain<InquiryDoc & { searchKeys?: string[] }>(d.data(), d.id);
    void _k;
    return rest as InquiryDoc;
  });
  const byStatus = Object.fromEntries(INQUIRY_STATUSES.map((st) => [st, items.filter((i) => i.status === st).length]));
  const agents = new Map<string, { agent: string; count: number; completed: number }>();
  for (const i of items) {
    const k = i.assignedAgentId ?? "none";
    const cur = agents.get(k) ?? { agent: i.assignedAgentName ?? "Unassigned", count: 0, completed: 0 };
    cur.count++;
    if (i.status === "Completed") cur.completed++;
    agents.set(k, cur);
  }
  const byDay = new Map<string, number>();
  items.forEach((i) => byDay.set(i.createdDate, (byDay.get(i.createdDate) ?? 0) + 1));
  return {
    from, to, today, total: items.length, completed: byStatus["Completed"], byStatus,
    byAgent: [...agents.values()].sort((a, b) => b.count - a.count),
    byDay: [...byDay.entries()].sort().map(([date, count]) => ({ date, count })),
    ...(() => { const r = pageOf(items, page, incomplete); return { items: r.items, meta: r.meta }; })(),
  };
}

export async function collectionsReport(actor: SessionUser, p: z.infer<typeof salesQuery>, page: { limit: number; offset: number } = { limit: 100, offset: 0 }) {
  const s = await getSettings();
  const today = todayStr(s.timezone);
  const from = p.from ?? today;
  const to = p.to ?? today;
  return { from, to, today, ...(await collectionSummary(actor, from, to, p.agentId, page)) };
}

