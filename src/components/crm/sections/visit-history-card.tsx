"use client";
import { VisitHistoryList } from "@/components/crm/visit-history-list";
import type { XPerms } from "./types";

export function VisitHistoryCard({ inquiryId, xperms, archived }: { inquiryId: string; xperms: XPerms; archived?: boolean }) {
  return <VisitHistoryList inquiryId={inquiryId} xperms={xperms} archived={archived} />;
}
