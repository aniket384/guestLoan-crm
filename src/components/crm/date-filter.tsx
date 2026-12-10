"use client";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Download } from "lucide-react";

export function DateFilter({ from, to, onChange, exportHref, children }: { from: string; to: string; onChange: (f: string, t: string) => void; exportHref?: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end gap-3">
      <label className="text-xs font-medium text-slate-500">From<Input type="date" value={from} max={to || undefined} onChange={(e) => onChange(e.target.value, to)} className="mt-1 w-40" /></label>
      <label className="text-xs font-medium text-slate-500">To<Input type="date" value={to} min={from || undefined} onChange={(e) => onChange(from, e.target.value)} className="mt-1 w-40" /></label>
      {children}
      {exportHref && <Button asChild variant="secondary"><a href={exportHref} download><Download className="h-4 w-4" /> Export CSV</a></Button>}
    </div>
  );
}
