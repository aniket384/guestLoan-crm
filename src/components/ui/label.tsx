import * as React from "react";
import * as L from "@radix-ui/react-label";
import { cn } from "@/lib/utils";

export const Label = ({ className, ...p }: React.ComponentProps<typeof L.Root>) => (
  <L.Root className={cn("mb-1.5 block text-sm font-medium text-slate-700", className)} {...p} />
);

export function Field({ label, error, hint, children, className }: { label: string; error?: string; hint?: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={className}>
      <label className="block">
        <span className="mb-1.5 block text-sm font-medium text-slate-700">{label}</span>
        {children}
      </label>
      {hint && !error && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
      {error && <p role="alert" className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  );
}
