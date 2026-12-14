import type { UserDoc } from "@/lib/types";

type P = Pick<UserDoc, "role" | "permissions">;

export function can(user: P | null | undefined, perm: string): boolean {
  if (!user) return false;
  if (user.role === "ADMIN") return true;
  return user.permissions.includes(perm);
}
export const canAny = (u: P | null | undefined, perms: string[]) => perms.some((p) => can(u, p));
export const isAdmin = (u: P | null | undefined) => u?.role === "ADMIN";

/** Data scope: agents only see records assigned to them. */
export const scopeAgentId = (u: UserDoc): string | null => (u.role === "ADMIN" ? null : u.uid);

export type NavItem = { key: string; href: string; icon: string; perm: string | null; adminOnly?: boolean };

export const NAV: NavItem[] = [
  { key: "dashboard", href: "/dashboard", icon: "LayoutDashboard", perm: null },
  { key: "inquiry", href: "/inquiries", icon: "FileText", perm: "inquiry.view" },
  { key: "documents", href: "/documents", icon: "FileCheck2", perm: "documents.view" },
  { key: "application", href: "/applications", icon: "ClipboardList", perm: "application.view" },
  { key: "sanction", href: "/sanction-mail", icon: "MailCheck", perm: "sanction.view" },
  { key: "disbursement", href: "/disbursement-mail", icon: "Send", perm: "disbursement.view" },
  { key: "sales", href: "/daily-sales", icon: "TrendingUp", perm: "sales.view" },
  { key: "daily-collections", href: "/daily-collections", icon: "Wallet", perm: "collections.view" },
  { key: "agents", href: "/agents", icon: "Users", perm: null, adminOnly: true },
  { key: "collections", href: "/collections", icon: "HandCoins", perm: "collections.view" },
  { key: "loans", href: "/loans", icon: "Landmark", perm: "loans.view" },
  { key: "ptp", href: "/promises", icon: "CalendarClock", perm: "ptp.view" },
  { key: "calls", href: "/calls", icon: "PhoneCall", perm: "calls.view" },
  { key: "visits", href: "/field-visits", icon: "MapPin", perm: "visits.view" },
  { key: "settings", href: "/settings", icon: "Settings", perm: null, adminOnly: true },
];

export const navFor = (u: P) => NAV.filter((n) => (n.adminOnly ? u.role === "ADMIN" : n.perm ? can(u, n.perm) : true));
