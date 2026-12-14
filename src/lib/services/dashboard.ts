import { scanAll } from "./paging";
import "server-only";
import { db, COL, plain } from "./base";
import { INQUIRY_STATUSES } from "@/lib/constants";
import { lastNDays, todayStr } from "@/lib/dates";
import { can } from "@/lib/auth/permissions";
import type { SessionUser } from "@/lib/auth/session";
import { getSettings } from "./settings";
import { agentDirectory } from "./users";
import { decorate, type EmiDocExt } from "./collections";
import type { InquiryDoc } from "@/lib/types";
import { listDocumentQueue } from "./documents";

const scopeQ = (q: FirebaseFirestore.Query, actor: SessionUser) => (actor.role === "ADMIN" ? q : q.where("assignedAgentId", "==", actor.uid));

export async function dashboardData(actor: SessionUser) {
  const s = await getSettings();
  const today = todayStr(s.timezone);
  const days = lastNDays(14, s.timezone);
  const showInq = can(actor, "inquiry.view") || can(actor, "application.view");
  const showCol = can(actor, "collections.view");
  const out: Record<string, unknown> = { today, canInquiry: showInq, canCollections: showCol };

  const inqBlock = async () => {
    if (!showInq) return;
    const inq = () => scopeQ(db().collection(COL.inquiries).where("archived", "==", false), actor);
    const countsP = Promise.all([inq().count().get(), ...INQUIRY_STATUSES.map((st) => inq().where("status", "==", st).count().get())]);
    const recentP = scanAll(inq().where("createdDate", ">=", days[0]).orderBy("createdDate", "desc"));
    const docsP = can(actor, "documents.view") ? listDocumentQueue(actor, "pending", { limit: 6, offset: 0 }).then((r) => r.items) : Promise.resolve(null);
    const agentsP = (actor.role === "ADMIN" ? agentDirectory() : Promise.resolve([{ uid: actor.uid, name: actor.name }])).then((agents) =>
      Promise.all(
        agents.map(async (a) => {
          const base = db().collection(COL.inquiries).where("archived", "==", false).where("assignedAgentId", "==", a.uid);
          const [t, c] = await Promise.all([base.count().get(), base.where("status", "==", "Completed").count().get()]);
          return { agent: a.name, total: t.data().count, completed: c.data().count };
        }),
      ),
    );
    const [[total, ...byStatus], recentSnap, pendingDocs, perAgent] = await Promise.all([countsP, recentP, docsP, agentsP]);
    const statusCounts = Object.fromEntries(INQUIRY_STATUSES.map((st, i) => [st, byStatus[i].data().count]));
    const recentAll = recentSnap.docs.map((d) => plain<InquiryDoc>(d.data(), d.id));
    const perDay = new Map(days.map((d) => [d, 0]));
    recentAll.forEach((i) => perDay.set(i.createdDate, (perDay.get(i.createdDate) ?? 0) + 1));
    Object.assign(out, {
      totalInquiries: total.data().count,
      statusCounts,
      salesToday: perDay.get(today) ?? 0,
      salesSeries: [...perDay.entries()].map(([date, count]) => ({ date, count })),
      agentPerformance: perAgent.filter((a) => a.total > 0 || actor.role === "AGENT"),
      recentInquiries: recentAll.slice(0, 6).map((i) => ({ id: i.id, inquiryNo: i.inquiryNo, customerName: i.customerName, status: i.status, agent: i.assignedAgentName, createdDate: i.createdDate })),
    });
    if (pendingDocs) out.pendingDocs = pendingDocs;
  };

  const colBlock = async () => {
    if (!showCol) return;
    const emi = () => scopeQ(db().collection(COL.emiRecords).where("open", "==", true), actor);
    const overdueP = scopeQ(db().collection(COL.emiRecords).where("open", "==", true).where("dueDate", "<", today), actor).orderBy("dueDate", "asc").limit(6).get();
    const countsP = Promise.all([emi().where("dueDate", ">=", today).count().get(), emi().where("dueDate", "<", today).count().get()]);
    let cq: FirebaseFirestore.Query = db().collection(COL.collections).where("collectedDate", ">=", days[0]);
    cq = scopeQ(cq, actor);
    const pvP = scopeQ(db().collection(COL.collections).where("verificationStatus", "==", "PENDING_VERIFICATION"), actor).count().get();
    const [[pending, overdue], colSnap, overdueSnap, pv] = await Promise.all([countsP, cq.orderBy("collectedDate", "desc").limit(2000).get(), overdueP, pvP]);
    // Only VERIFIED (or legacy, instantly-applied) payments count as collected; pending/rejected/reversed never do.
    const cols = colSnap.docs.map((d) => d.data() as { collectedDate: string; amountMinor: number; customerName: string; transactionId: string; platform: string; verificationStatus?: string }).filter((c) => !c.verificationStatus || c.verificationStatus === "VERIFIED");
    const perDay = new Map(days.map((d) => [d, 0]));
    cols.forEach((c) => perDay.set(c.collectedDate, (perDay.get(c.collectedDate) ?? 0) + c.amountMinor));
    const todays = cols.filter((c) => c.collectedDate === today);
    Object.assign(out, {
      collectionsToday: todays.reduce((a, c) => a + c.amountMinor, 0),
      collectionsTodayCount: todays.length,
      pendingCollections: pending.data().count,
      pendingVerification: pv.data().count,
      overdueCollections: overdue.data().count,
      collectionSeries: [...perDay.entries()].map(([date, amountMinor]) => ({ date, amountMinor })),
      todaysCollections: todays.slice(0, 6),
      overdueList: overdueSnap.docs.map((d) => decorate(plain<EmiDocExt>(d.data(), d.id), today)),
    });
  };
  await Promise.all([inqBlock(), colBlock()]);
  return out;
}
