import "server-only";
import { db, COL, nowIso, plain } from "./base";
import { addDays, fmtDate, todayStr } from "@/lib/dates";
import { formatMinor } from "@/lib/money";
import { getSettings } from "./settings";
import type { SessionUser } from "@/lib/auth/session";
import type { EmiDoc } from "@/lib/types";
import { sweepMissedPtps } from "./ptp";

export type NotificationRow = { id: string; kind: string; title: string; body: string; link: string; date: string; read: boolean; createdAt: string };

export async function createOnce(id: string, data: Record<string, unknown>) {
  try {
    await db().collection(COL.notifications).doc(id).create(data);
    return true;
  } catch (e) {
    if ((e as { code?: number }).code === 6) return false; // ALREADY_EXISTS
    throw e;
  }
}

/** Idempotent generator: deterministic ids mean each reminder is created once per recipient. */
export async function generateNotifications(force = false) {
  const runRef = db().collection(COL.systemSettings).doc("notificationRun");
  const run = await runRef.get();
  const last = run.exists ? (run.data()!.at as string) : "";
  if (!force && last && Date.now() - new Date(last).getTime() < 5 * 60_000) return { created: 0, skipped: true };
  await runRef.set({ at: nowIso() });
  const s = await getSettings();
  const today = todayStr(s.timezone);
  const limitDate = addDays(today, s.reminderDaysBefore);
  const admins = (await db().collection(COL.users).where("role", "==", "ADMIN").where("active", "==", true).get()).docs.map((d) => d.id);
  const emiSnap = await db().collection(COL.emiRecords).where("open", "==", true).where("dueDate", "<=", limitDate).orderBy("dueDate").limit(1000).get();
  let created = 0;
  const base = { read: false, createdAt: nowIso() };
  for (const d of emiSnap.docs) {
    const e = plain<EmiDoc>(d.data(), d.id);
    const kind = e.dueDate < today ? "overdue" : e.dueDate === today ? "due_today" : "upcoming";
    const out = e.amountMinor - e.paidMinor;
    const title = kind === "overdue" ? `Overdue EMI — ${e.customerName}` : kind === "due_today" ? `EMI due today — ${e.customerName}` : `Upcoming EMI — ${e.customerName}`;
    const body = `EMI #${e.installmentNo} of ${formatMinor(out)} ${kind === "overdue" ? "was due" : "is due"} ${fmtDate(e.dueDate)}`;
    const recips = new Set([...admins, ...(e.assignedAgentId ? [e.assignedAgentId] : [])]);
    for (const uid of recips) {
      if (await createOnce(`emi_${e.id}_${kind}_${uid}`, { ...base, kind, title, body, link: `/collections?status=${kind === "upcoming" ? "upcoming" : kind}`, date: e.dueDate, forUserId: uid })) created++;
    }
  }
  const feeLimit = addDays(today, s.feeReminderDays);
  const fees = await db().collection(COL.feeUpdates).where("status", "==", "Scheduled").where("dueDate", "<=", feeLimit).get();
  for (const d of fees.docs) {
    const f = d.data();
    for (const uid of admins) {
      if (await createOnce(`fee_${d.id}_${uid}`, { ...base, kind: "fee_update", title: `Fee update: ${f.title}`, body: `Scheduled for ${fmtDate(f.dueDate)}`, link: "/collections?tab=fees", date: f.dueDate, forUserId: uid })) created++;
    }
  }
  const ptp = await sweepMissedPtps(createOnce);
  return { created, skipped: false, missedPtps: ptp.marked };
}

export async function listNotifications(actor: SessionUser, limit = 30) {
  const snap = await db().collection(COL.notifications).where("forUserId", "==", actor.uid).orderBy("createdAt", "desc").limit(limit).get();
  const items = snap.docs.map((d) => plain<NotificationRow>(d.data(), d.id));
  return { items, unread: items.filter((i) => !i.read).length };
}

export async function markRead(actor: SessionUser, ids: string[] | "all") {
  const q = db().collection(COL.notifications).where("forUserId", "==", actor.uid).where("read", "==", false);
  if (ids !== "all") {
    const b = db().batch();
    const snap = await q.get();
    snap.docs.filter((d) => ids.includes(d.id)).forEach((d) => b.update(d.ref, { read: true }));
    await b.commit();
    return { ok: true };
  }
  // "all" really means all: loop until no unread remain (batches stay under the 500-write limit)
  for (let guard = 0; guard < 100; guard++) {
    const snap = await q.limit(400).get();
    if (snap.empty) break;
    const b = db().batch();
    snap.docs.forEach((d) => b.update(d.ref, { read: true }));
    await b.commit();
  }
  return { ok: true };
}
