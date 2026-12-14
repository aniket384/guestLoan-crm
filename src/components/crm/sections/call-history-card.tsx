"use client";
import { CallHistoryList } from "@/components/crm/call-history-list";
import type { XPerms } from "./types";

export function CallHistoryCard({ inquiryId, xperms, archived }: { inquiryId: string; xperms: XPerms; archived?: boolean }) {
  return <CallHistoryList inquiryId={inquiryId} xperms={xperms} archived={archived} />;
}
