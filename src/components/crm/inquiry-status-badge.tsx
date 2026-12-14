import { StatusBadge } from "@/components/ui/badge";

/**
 * Inquiry/application status. A rejected record shows a distinct red "Rejected" status (with the reason on hover and,
 * optionally, as a subtitle) instead of its stored workflow status; the stored status stays in the data and in the tooltip.
 */
export function InquiryStatusBadge({ status, rejected, reason, showReason }: { status: string; rejected?: boolean; reason?: string | null; showReason?: boolean }) {
  if (!rejected) return <StatusBadge status={status} />;
  const title = `Rejected${reason ? `: ${reason}` : ""} (was ${status})`;
  return (
    <span className="inline-flex flex-col items-start gap-0.5" title={title}>
      <StatusBadge status="Rejected" />
      {showReason && reason ? <span className="max-w-[12rem] truncate text-xs text-slate-500">{reason}</span> : null}
    </span>
  );
}
