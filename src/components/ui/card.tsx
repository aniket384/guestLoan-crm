import { cn } from "@/lib/utils";

export const Card = ({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("rounded-xl border border-slate-200 bg-white shadow-sm", className)} {...p} />
);
export const CardHeader = ({ className, title, action, description }: { className?: string; title: React.ReactNode; action?: React.ReactNode; description?: string }) => (
  <div className={cn("flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 sm:px-5", className)}>
    <div className="min-w-0">
      <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
      {description && <p className="mt-0.5 text-xs text-slate-500">{description}</p>}
    </div>
    {action}
  </div>
);
export const CardBody = ({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) => <div className={cn("p-4 sm:p-5", className)} {...p} />;
