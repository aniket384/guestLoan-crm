import { cn } from "@/lib/utils";

const tones = {
  neutral: "bg-slate-100 text-slate-700 ring-slate-200",
  indigo: "bg-indigo-50 text-indigo-700 ring-indigo-200",
  green: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  orange: "bg-amber-50 text-amber-800 ring-amber-200",
  red: "bg-red-50 text-red-700 ring-red-200",
  blue: "bg-sky-50 text-sky-700 ring-sky-200",
};
export type Tone = keyof typeof tones;

export function Badge({ tone = "neutral", className, children }: { tone?: Tone; className?: string; children: React.ReactNode }) {
  return <span className={cn("inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset", tones[tone], className)}>{children}</span>;
}

const statusTone: Record<string, Tone> = {
  "In Process": "blue", "Documentation Pending": "orange", "Verification Pending": "orange", Approved: "indigo", Completed: "green",
  "Not Uploaded": "neutral", Uploaded: "blue", "Pending Verification": "orange", Verified: "green", Rejected: "red", "Re-upload Required": "red",
  Paid: "green", Overdue: "red", "Due Today": "orange", Upcoming: "blue", "Partially Paid": "orange", "Partially Collected": "orange", "Not Collected": "red",
  Scheduled: "orange", Updated: "green", Active: "green", Inactive: "neutral",
  PAID: "green", OVERDUE: "red", NEW_PTP: "indigo", PART_PAID: "orange", UPCOMING: "blue", DUE_TODAY: "orange", SUPERSEDED: "neutral",
  PENDING_VERIFICATION: "orange", VERIFIED: "green", REJECTED: "red", REVERSED: "neutral",
  PENDING: "orange", KEPT: "green", MISSED: "red", CANCELLED: "neutral",
};
export const StatusBadge = ({ status }: { status: string }) => <Badge tone={statusTone[status] ?? "neutral"}>{status.replaceAll("_", " ")}</Badge>;
