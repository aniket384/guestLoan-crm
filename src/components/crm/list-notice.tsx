"use client";
import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";

export type PageMeta = { returned: number; matched: number; limit: number; offset: number; hasMore: boolean; incomplete: boolean };

export const PAGE_STEP = 100;

/** Page size state for capped lists: "Show more" simply asks the server for a larger page. */
export function useLimit(step = PAGE_STEP) {
  const [limit, setLimit] = useState(step);
  return { limit, more: () => setLimit((l) => l + step), reset: () => setLimit(step) };
}

/** Always tells the user when a list or total is partial. Nothing is hidden silently. */
export function ListNotice({ meta, onMore, noun = "records" }: { meta?: PageMeta | null; onMore?: () => void; noun?: string }) {
  if (!meta || (!meta.hasMore && !meta.incomplete)) return null;
  return (
    <div className="space-y-2 border-t border-slate-100 p-3 text-center text-sm">
      {meta.incomplete && (
        <p role="alert" data-testid="list-incomplete" className="mx-auto flex max-w-xl items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-left text-amber-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>Results are incomplete: too many {noun} match, so only the first {meta.matched.toLocaleString()} were read. Narrow the filters or date range to see everything.</span>
        </p>
      )}
      {meta.hasMore && (
        <div className="flex flex-col items-center gap-2">
          <span data-testid="list-count" className="text-xs text-slate-500">Showing {(meta.offset + meta.returned).toLocaleString()} of {meta.matched.toLocaleString()}{meta.incomplete ? "+" : ""} {noun}</span>
          {onMore && <Button variant="secondary" size="sm" data-testid="list-more" onClick={onMore}>Show more</Button>}
        </div>
      )}
    </div>
  );
}
