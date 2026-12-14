import Link from "next/link";
import { Clock, FileWarning, ShieldQuestion, BadgeCheck, CheckCircle2, TrendingUp, Wallet, Hourglass, AlertTriangle, FileText } from "lucide-react";
import { requireUser } from "@/lib/auth/session";
import { dashboardData } from "@/lib/services/dashboard";
import { StatCard } from "@/components/crm/stat-card";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { AgentBars, CollectionsChart, SalesChart, StatusDonut } from "@/components/crm/charts";
import { StatusBadge } from "@/components/ui/badge";
import { Empty, PageHeader } from "@/components/ui/states";
import { formatMinor } from "@/lib/money";
import { fmtDate } from "@/lib/dates";

export const metadata = { title: "Dashboard" };
type EmiRow = { id: string; customerName: string; dueDate: string; overdueDays: number; outstandingMinor: number; assignedAgentName: string | null };

export default async function DashboardPage() {
  const user = await requireUser();
  const d = (await dashboardData(user)) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const sc = (d.statusCounts ?? {}) as Record<string, number>;
  return (
    <>
      <PageHeader title={`Welcome, ${user.name.split(" ")[0]}`} description={user.role === "ADMIN" ? "Organization-wide overview" : "Your assigned records"} />
      {!d.canInquiry && !d.canCollections && <Card><Empty title="No modules enabled" hint="Ask an administrator to grant you access to a module." /></Card>}

      {d.canInquiry && (
        <section aria-label="Inquiry statistics" className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
          <StatCard label="Total inquiries" value={d.totalInquiries} icon={FileText} href="/inquiries" />
          <StatCard label="In process" value={sc["In Process"] ?? 0} icon={Clock} tone="blue" href="/inquiries?status=In%20Process" />
          <StatCard label="Documentation pending" value={sc["Documentation Pending"] ?? 0} icon={FileWarning} tone="orange" href="/inquiries?status=Documentation%20Pending" />
          <StatCard label="Verification pending" value={sc["Verification Pending"] ?? 0} icon={ShieldQuestion} tone="orange" href="/inquiries?status=Verification%20Pending" />
          <StatCard label="Approved" value={sc["Approved"] ?? 0} icon={BadgeCheck} href="/inquiries?status=Approved" />
          <StatCard label="Completed" value={sc["Completed"] ?? 0} icon={CheckCircle2} tone="green" href="/inquiries?status=Completed" />
        </section>
      )}
      {d.canCollections && (
        <section aria-label="Collection statistics" className={`grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 xl:grid-cols-4 ${d.canInquiry ? "mt-3" : ""}`}>
          {d.canInquiry && <StatCard label="Total daily sales" value={d.salesToday} sub="Inquiries created today" icon={TrendingUp} href="/daily-sales" />}
          <StatCard label="Daily collections" value={formatMinor(d.collectionsToday)} sub={`${d.collectionsTodayCount} collection(s) today`} icon={Wallet} tone="green" href="/daily-collections" />
          <StatCard label="Pending collections" value={d.pendingCollections} icon={Hourglass} tone="orange" href="/collections?status=open" />
          <StatCard label="Overdue collections" value={d.overdueCollections} icon={AlertTriangle} tone="red" href="/collections?status=overdue" />
          {d.pendingVerification > 0 && <StatCard label="Awaiting verification" value={d.pendingVerification} sub="Payments not yet counted" icon={Clock} tone="orange" href="/collections?tab=payments" />}
        </section>
      )}

      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        {d.canInquiry && <Card className="min-w-0"><CardHeader title="Daily sales" description="Inquiries created, last 14 days" /><CardBody><SalesChart data={d.salesSeries} /></CardBody></Card>}
        {d.canCollections && <Card className="min-w-0"><CardHeader title="Daily collections" description="Amount collected, last 14 days" /><CardBody><CollectionsChart data={d.collectionSeries} /></CardBody></Card>}
        {d.canInquiry && <Card className="min-w-0"><CardHeader title="Inquiry status distribution" /><CardBody><StatusDonut counts={sc} /></CardBody></Card>}
        {d.canInquiry && <Card className="min-w-0"><CardHeader title="Agent-wise inquiry performance" /><CardBody><AgentBars data={d.agentPerformance} /></CardBody></Card>}
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        {d.canInquiry && (
          <Card className="min-w-0">
            <CardHeader title="Recent inquiries" action={<Link href="/inquiries" className="text-xs font-medium text-indigo-700">View all</Link>} />
            {d.recentInquiries.length ? (
              <ul className="divide-y divide-slate-100">
                {d.recentInquiries.map((i: { id: string; inquiryNo: string; customerName: string; status: string; agent: string | null }) => (
                  <li key={i.id}><Link href={`/inquiries/${i.id}`} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50 sm:px-5">
                    <span className="min-w-0"><span className="block truncate text-sm font-medium text-slate-900">{i.customerName}</span><span className="block truncate text-xs text-slate-500">{i.inquiryNo} · {i.agent ?? "Unassigned"}</span></span>
                    <StatusBadge status={i.status} />
                  </Link></li>
                ))}
              </ul>
            ) : <Empty title="No recent inquiries" />}
          </Card>
        )}
        {Array.isArray(d.pendingDocs) && (
          <Card className="min-w-0">
            <CardHeader title="Pending documents" action={<Link href="/documents" className="text-xs font-medium text-indigo-700">Open queue</Link>} />
            {d.pendingDocs.length ? (
              <ul className="divide-y divide-slate-100">
                {d.pendingDocs.map((p: { id: string; inquiryId: string; customerName: string; label: string; status: string }) => (
                  <li key={p.id}><Link href={`/inquiries/${p.inquiryId}`} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50 sm:px-5">
                    <span className="min-w-0"><span className="block truncate text-sm font-medium text-slate-900">{p.label}</span><span className="block truncate text-xs text-slate-500">{p.customerName}</span></span>
                    <StatusBadge status={p.status} />
                  </Link></li>
                ))}
              </ul>
            ) : <Empty title="Nothing waiting for verification" />}
          </Card>
        )}
        {d.canCollections && (
          <Card className="min-w-0">
            <CardHeader title="Today's collections" action={<Link href="/daily-collections" className="text-xs font-medium text-indigo-700">Details</Link>} />
            {d.todaysCollections.length ? (
              <ul className="divide-y divide-slate-100">
                {d.todaysCollections.map((c: { customerName: string; amountMinor: number; platform: string; transactionId: string }, i: number) => (
                  <li key={i} className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
                    <span className="min-w-0"><span className="block truncate text-sm font-medium text-slate-900">{c.customerName}</span><span className="block truncate text-xs text-slate-500">{c.platform}{c.transactionId ? ` · ${c.transactionId}` : ""}</span></span>
                    <span className="text-sm font-semibold text-emerald-700">{formatMinor(c.amountMinor)}</span>
                  </li>
                ))}
              </ul>
            ) : <Empty title="No collections recorded today" />}
          </Card>
        )}
        {d.canCollections && (
          <Card className="min-w-0">
            <CardHeader title="Overdue records" action={<Link href="/collections?status=overdue" className="text-xs font-medium text-indigo-700">View all</Link>} />
            {d.overdueList.length ? (
              <ul className="divide-y divide-slate-100">
                {(d.overdueList as EmiRow[]).map((e) => (
                  <li key={e.id} className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
                    <span className="min-w-0"><span className="block truncate text-sm font-medium text-slate-900">{e.customerName}</span><span className="block truncate text-xs text-slate-500">Due {fmtDate(e.dueDate)} · {e.assignedAgentName ?? "Unassigned"}</span></span>
                    <span className="text-right"><span className="block text-sm font-semibold text-red-600">{formatMinor(e.outstandingMinor)}</span><span className="block text-xs text-red-500">{e.overdueDays}d overdue</span></span>
                  </li>
                ))}
              </ul>
            ) : <Empty title="No overdue EMIs" />}
          </Card>
        )}
      </div>
    </>
  );
}
