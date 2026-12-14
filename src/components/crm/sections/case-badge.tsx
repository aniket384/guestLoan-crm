import { Badge, type Tone } from "@/components/ui/badge";

const caseTone: Record<string, Tone> = { FRESH: "blue", ACTIVE: "green", RELOAN: "orange", PART_CLOSED: "indigo", CLOSED: "neutral" };
/** Case lifecycle badge (FRESH … CLOSED). Not the same concept as the EMI status PART_PAID. */
export const CaseBadge = ({ status }: { status?: string }) => <Badge tone={caseTone[status ?? "FRESH"] ?? "neutral"}>{(status ?? "FRESH").replace("_", " ")}</Badge>;
