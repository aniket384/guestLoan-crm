import { requireUser } from "@/lib/auth/session";
import { navFor } from "@/lib/auth/permissions";
import { getSettings } from "@/lib/services/settings";
import { NAV_LABELS } from "@/lib/nav-labels";
import { AppShell } from "@/components/layout/app-shell";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const settings = await getSettings();
  const nav = navFor(user)
    .map((n) => ({ href: n.href, icon: n.icon, key: n.key, label: NAV_LABELS[n.key] }));
  return (
    <AppShell user={{ name: user.name, email: user.email, role: user.role }} nav={nav} company={settings.companyName}>
      {children}
    </AppShell>
  );
}
