import type { LoanDoc } from "@/lib/types";

export type LoanLabel = "Fresh" | "Reloan" | "Extend" | "Close";
export const LOAN_LABELS: LoanLabel[] = ["Fresh", "Reloan", "Extend", "Close"];
export const LOAN_LABEL_TONE: Record<LoanLabel, "green" | "blue" | "orange" | "neutral"> = { Fresh: "green", Reloan: "blue", Extend: "orange", Close: "neutral" };

/** Display label for a loan: Close (closed), Extend (schedule revised by an extension), Reloan (new loan to an existing customer) or Fresh. */
export function loanLabel(l: Pick<LoanDoc, "status" | "scheduleVersion" | "loanType">): LoanLabel {
  if (l.status === "CLOSED") return "Close";
  if ((l.scheduleVersion ?? 1) > 1) return "Extend";
  if (l.loanType === "RELOAN") return "Reloan";
  return "Fresh";
}
