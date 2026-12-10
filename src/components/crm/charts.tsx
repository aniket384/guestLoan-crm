"use client";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatMinor } from "@/lib/money";

const COLORS: Record<string, string> = {
  "In Process": "#0ea5e9", "Documentation Pending": "#f59e0b", "Verification Pending": "#fb923c", Approved: "#4f46e5", Completed: "#10b981",
};
const short = (d: string) => d.slice(8) + "/" + d.slice(5, 7);
const tip = { contentStyle: { borderRadius: 10, border: "1px solid #e2e8f0", fontSize: 12 } };

export function SalesChart({ data }: { data: { date: string; count: number }[] }) {
  return (
    <div className="h-64 w-full" role="img" aria-label="Daily sales chart">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ left: -20, right: 8, top: 8 }}>
          <defs><linearGradient id="g1" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#4f46e5" stopOpacity={0.3} /><stop offset="100%" stopColor="#4f46e5" stopOpacity={0} /></linearGradient></defs>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
          <XAxis dataKey="date" tickFormatter={short} tick={{ fontSize: 11, fill: "#64748b" }} tickLine={false} axisLine={false} interval="preserveStartEnd" />
          <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#64748b" }} tickLine={false} axisLine={false} />
          <Tooltip {...tip} labelFormatter={(l) => String(l)} formatter={(v) => [v, "Inquiries"]} />
          <Area type="monotone" dataKey="count" stroke="#4f46e5" strokeWidth={2} fill="url(#g1)" />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function CollectionsChart({ data }: { data: { date: string; amountMinor: number }[] }) {
  const rows = data.map((d) => ({ date: d.date, amount: d.amountMinor / 100 }));
  return (
    <div className="h-64 w-full" role="img" aria-label="Daily collections chart">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ left: -10, right: 8, top: 8 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
          <XAxis dataKey="date" tickFormatter={short} tick={{ fontSize: 11, fill: "#64748b" }} tickLine={false} axisLine={false} interval="preserveStartEnd" />
          <YAxis tick={{ fontSize: 11, fill: "#64748b" }} tickLine={false} axisLine={false} tickFormatter={(v) => (v >= 1000 ? `${v / 1000}k` : String(v))} />
          <Tooltip {...tip} formatter={(v) => [formatMinor(Math.round(Number(v) * 100)), "Collected"]} />
          <Bar dataKey="amount" fill="#10b981" radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function StatusDonut({ counts }: { counts: Record<string, number> }) {
  const data = Object.entries(counts).map(([name, value]) => ({ name, value }));
  const total = data.reduce((s, d) => s + d.value, 0);
  if (!total) return <p className="py-16 text-center text-sm text-slate-500">No inquiries yet.</p>;
  return (
    <div className="h-64 w-full" role="img" aria-label="Inquiry status distribution">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie data={data} dataKey="value" nameKey="name" innerRadius="55%" outerRadius="80%" paddingAngle={2} cx="50%" cy="45%">
            {data.map((d) => <Cell key={d.name} fill={COLORS[d.name]} />)}
          </Pie>
          <Tooltip {...tip} />
          <Legend iconType="circle" wrapperStyle={{ fontSize: 11 }} />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}

export function AgentBars({ data }: { data: { agent: string; total: number; completed: number }[] }) {
  if (!data.length) return <p className="py-16 text-center text-sm text-slate-500">No agent activity yet.</p>;
  return (
    <div className="h-64 w-full" role="img" aria-label="Agent-wise inquiry performance">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ left: -20, right: 8, top: 8 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
          <XAxis dataKey="agent" tick={{ fontSize: 11, fill: "#64748b" }} tickLine={false} axisLine={false} interval={0} tickFormatter={(v: string) => (v.length > 9 ? v.slice(0, 8) + "…" : v)} />
          <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#64748b" }} tickLine={false} axisLine={false} />
          <Tooltip {...tip} />
          <Legend iconType="circle" wrapperStyle={{ fontSize: 11 }} />
          <Bar dataKey="total" name="Total" fill="#4f46e5" radius={[4, 4, 0, 0]} />
          <Bar dataKey="completed" name="Completed" fill="#10b981" radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
