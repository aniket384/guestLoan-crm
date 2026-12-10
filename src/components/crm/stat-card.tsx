import Link from "next/link";
import { cn } from "@/lib/utils";

const tones = {
  indigo: "bg-indigo-50 text-indigo-700", green: "bg-emerald-50 text-emerald-700", orange: "bg-amber-50 text-amber-700",
  red: "bg-red-50 text-red-700", blue: "bg-sky-50 text-sky-700", slate: "bg-slate-100 text-slate-600",
};

export function StatCard({ label, value, icon: Icon, tone = "indigo", href, sub }: {
  label: string; value: React.ReactNode; icon: React.ComponentType<{ className?: string }>; tone?: keyof typeof tones; href?: string; sub?: string;
}) {
  const body = (
    <div className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-indigo-200 hover:shadow-md">
      <div className="min-w-0">
        <p className="truncate text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
        <p className="mt-1.5 truncate text-2xl font-semibold tracking-tight text-slate-900">{value}</p>
        {sub && <p className="mt-0.5 truncate text-xs text-slate-500">{sub}</p>}
      </div>
      <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-lg", tones[tone])}><Icon className="h-5 w-5" /></span>
    </div>
  );
  return href ? <Link href={href} className="block min-w-0">{body}</Link> : body;
}
