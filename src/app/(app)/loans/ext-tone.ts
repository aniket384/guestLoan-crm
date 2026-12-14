import type { Tone } from "@/components/ui/badge";
import type { ExtensionStatus } from "@/lib/constants";

export const EXT_TONE: Record<ExtensionStatus, Tone> = {
  DRAFT: "neutral", SUBMITTED: "blue", UNDER_REVIEW: "orange", APPROVED: "indigo", REJECTED: "red", CANCELLED: "neutral", IMPLEMENTED: "green",
};
