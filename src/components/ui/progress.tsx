import { cn } from "@/lib/utils";

export function Progress({ value, className }: { value: number; className?: string }) {
  const tone = value >= 100 ? "bg-emerald-500" : value >= 50 ? "bg-indigo-600" : "bg-amber-500";
  return (
    <div role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100} className={cn("h-2 w-full overflow-hidden rounded-full bg-slate-100", className)}>
      <div className={cn("h-full rounded-full transition-all", tone)} style={{ width: `${Math.min(100, Math.max(0, value))}%` }} />
    </div>
  );
}
