import { cn } from "@/lib/utils";

/** Responsive table wrapper: scrolls inside the card, never the page. */
export const TableWrap = ({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) => <div className={cn("w-full overflow-x-auto", className)} {...p} />;
export const T = ({ className, ...p }: React.TableHTMLAttributes<HTMLTableElement>) => <table className={cn("w-full min-w-[640px] text-left text-sm", className)} {...p} />;
export const Th = ({ className, ...p }: React.ThHTMLAttributes<HTMLTableCellElement>) => (
  <th className={cn("whitespace-nowrap border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-slate-500", className)} {...p} />
);
export const Td = ({ className, ...p }: React.TdHTMLAttributes<HTMLTableCellElement>) => <td className={cn("border-b border-slate-100 px-4 py-3 align-middle text-slate-700", className)} {...p} />;
export const Tr = ({ className, ...p }: React.HTMLAttributes<HTMLTableRowElement>) => <tr className={cn("hover:bg-slate-50/70", className)} {...p} />;
